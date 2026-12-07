// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC3009} from "./interfaces/IERC3009.sol";

/// @title Layby
/// @notice Pay-in-N instalment plans for NFTs, paid in an EIP-3009 stablecoin (tUSD8).
///         The item and every payment stay in escrow here until the plan settles.
///         The plan id is the listing id: one item, at most one plan.
contract Layby is ReentrancyGuard, Ownable, IERC721Receiver {
    using SafeERC20 for IERC3009;

    enum Status { None, Listed, Active, PaidOff, Foreclosed, Cancelled, Delisted }
    enum Mode { Auth, Pull }

    struct Listing {
        address merchant;
        address nft;
        uint256 tokenId;
        uint128 price;
        uint16 downBps;
        uint8 count;
        uint32 interval;
        uint32 grace;
        uint16 restockBps;
    }

    struct Plan {
        address buyer;
        Mode mode;
        Status status; // single source of truth for an id's status, Listed included
        uint64 start;
        uint8 paidCount; // instalments 1..count paid so far (the down payment is k = 0)
        uint128 paid; // total tUSD8 paid in, down payment included
    }

    struct Sig {
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    error NotDue();
    error WindowClosed();
    error WrongStatus();
    error BadSignature();
    error BadPlan();
    error NotBuyer();
    error NotMerchant();
    error NftNotAllowed();
    error CannotRenounce();

    event NftAllowed(address indexed nft, bool allowed);
    event Listed(uint256 indexed id, address indexed merchant, address nft, uint256 tokenId, uint128 price);
    event Delisted(uint256 indexed id);
    event PlanStarted(uint256 indexed id, address indexed buyer, Mode mode, uint64 start);
    event Paid(uint256 indexed id, uint8 k, uint128 amount, address by);
    event PaidOff(uint256 indexed id);
    event Foreclosed(uint256 indexed id, uint256 refund, uint256 restock);
    event Cancelled(uint256 indexed id, uint256 refund, uint256 restock);

    uint16 public constant MAX_FEE_BPS = 300;
    uint16 public constant MAX_RESTOCK_BPS = 2000;
    uint8 public constant MAX_COUNT = 12;
    uint32 public constant MIN_INTERVAL = 60;
    uint32 public constant DOWN_WINDOW = 3600;
    uint256 public constant START_SLACK = 300;

    bytes32 public constant RECEIVE_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    IERC3009 public immutable token;
    address public immutable feeRecipient;
    uint16 public immutable feeBps;

    /// NFT contracts the owner trusts to escrow and transfer honestly (review I1).
    mapping(address => bool) public nftAllowed;

    uint256 private _listingCount;
    mapping(uint256 => Listing) private _listings;
    mapping(uint256 => Plan) private _plans;
    /// Stored authorisations for instalments 1..count (Mode.Auth).
    mapping(uint256 => mapping(uint8 => Sig)) private _sigs;

    constructor(address token_, address feeRecipient_, uint16 feeBps_) Ownable(msg.sender) {
        if (token_ == address(0) || feeRecipient_ == address(0) || feeBps_ > MAX_FEE_BPS) revert BadPlan();
        token = IERC3009(token_);
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
    }

    /// @notice Disabled: without an owner the NFT allowlist could never change again.
    function renounceOwnership() public view override onlyOwner {
        revert CannotRenounce();
    }

    // ------------------------------------------------------------------ listings

    /// @notice Owner allows or disallows an NFT contract for new listings. Disallowing does not
    ///         affect listings already made.
    function setNftAllowed(address nft, bool allowed) external onlyOwner {
        nftAllowed[nft] = allowed;
        emit NftAllowed(nft, allowed);
    }

    /// @notice List an NFT for instalment sale. Ids start at 1; the NFT moves into escrow now.
    function list(
        address nft,
        uint256 tokenId,
        uint128 price,
        uint16 downBps,
        uint8 count,
        uint32 interval,
        uint32 grace,
        uint16 restockBps
    ) external nonReentrant returns (uint256 id) {
        if (
            nft == address(0) || price == 0 || count == 0 || count > MAX_COUNT || interval < MIN_INTERVAL
                || grace == 0 || grace > interval || downBps > 10000 || restockBps > MAX_RESTOCK_BPS
        ) revert BadPlan();
        if (!nftAllowed[nft]) revert NftNotAllowed();

        id = ++_listingCount;
        _listings[id] = Listing({
            merchant: msg.sender,
            nft: nft,
            tokenId: tokenId,
            price: price,
            downBps: downBps,
            count: count,
            interval: interval,
            grace: grace,
            restockBps: restockBps
        });
        _plans[id].status = Status.Listed;

        IERC721(nft).transferFrom(msg.sender, address(this), tokenId);
        emit Listed(id, msg.sender, nft, tokenId, price);
    }

    /// @notice Merchant takes an unsold item back.
    function delist(uint256 id) external nonReentrant {
        Listing storage l = _listings[id];
        if (msg.sender != l.merchant) revert NotMerchant();
        Plan storage p = _plans[id];
        if (p.status != Status.Listed) revert WrongStatus();
        p.status = Status.Delisted;
        IERC721(l.nft).transferFrom(address(this), l.merchant, l.tokenId);
        emit Delisted(id);
    }

    // ------------------------------------------------------------------ schedule views

    /// @notice k = 0 is the down payment; k in 1..count are instalments, the last takes the dust.
    function amountOf(uint256 id, uint8 k) public view returns (uint128) {
        Listing storage l = _listings[id];
        if (k > l.count) revert BadPlan();
        uint128 down = uint128((uint256(l.price) * l.downBps) / 10000);
        if (k == 0) return down;
        uint128 rest = l.price - down;
        uint128 each = rest / l.count;
        if (k == l.count) return each + (rest - each * l.count);
        return each;
    }

    /// @notice The EIP-3009 validity window of payment k for a plan starting at `start`.
    function windowOf(uint256 id, uint8 k, uint64 start) public view returns (uint256 validAfter, uint256 validBefore) {
        Listing storage l = _listings[id];
        if (k > l.count) revert BadPlan();
        if (k == 0) return (0, uint256(start) + DOWN_WINDOW);
        validAfter = uint256(start) + uint256(k) * l.interval;
        validBefore = validAfter + l.grace;
    }

    /// @notice The EIP-3009 nonce of payment k: keccak256(abi.encode(chainid, this, id, k)).
    function nonceOf(uint256 id, uint8 k) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), id, k));
    }

    // ------------------------------------------------------------------ checkout

    /// @notice Start a plan: pays the down payment now and stores the signed instalments 1..count.
    function checkoutWithAuths(uint256 id, uint64 start, Sig[] calldata sigs) external nonReentrant {
        Plan storage p = _plans[id];
        if (p.status != Status.Listed) revert WrongStatus();
        Listing storage l = _listings[id];
        uint8 count = l.count;
        if (sigs.length != uint256(count) + 1) revert BadPlan();
        _checkStart(id, start);

        // Check every signature before storing anything.
        bytes32 domainSeparator = token.DOMAIN_SEPARATOR();
        for (uint8 k = 0; k <= count; k++) {
            Sig calldata s = sigs[k];
            if (_signer(domainSeparator, id, k, start, msg.sender, s) != msg.sender) revert BadSignature();
        }

        _startPlan(id, Mode.Auth, start);
        for (uint8 k = 1; k <= count; k++) {
            _sigs[id][k] = sigs[k];
        }

        uint128 down = _redeem(id, 0, msg.sender, start, sigs[0]);
        _record(id, 0, down);
    }

    /// @notice Start a plan in pull mode: the down payment (and later `payNext`) come from
    ///         plain ERC-20 allowance. The buyer is msg.sender, so smart accounts work too.
    function checkout(uint256 id, uint64 start) external nonReentrant {
        if (_plans[id].status != Status.Listed) revert WrongStatus();
        _checkStart(id, start);
        _startPlan(id, Mode.Pull, start);
        uint128 down = amountOf(id, 0);
        _pull(msg.sender, down);
        _record(id, 0, down);
    }

    // ------------------------------------------------------------------ collection

    /// @notice Anyone may submit the next due instalment once its window is open.
    function collect(uint256 id) external nonReentrant {
        Plan storage p = _plans[id];
        if (p.status != Status.Active || p.mode != Mode.Auth) revert WrongStatus();
        uint8 k = p.paidCount + 1;
        (uint256 validAfter, uint256 validBefore) = windowOf(id, k, p.start);
        if (block.timestamp <= validAfter) revert NotDue();
        if (block.timestamp >= validBefore) revert WindowClosed();

        uint128 amount = _redeem(id, k, p.buyer, p.start, _sigs[id][k]);
        delete _sigs[id][k];
        _record(id, k, amount);
    }

    /// @notice Pay the next instalment from msg.sender's allowance (anyone may pay for the buyer).
    ///         Allowed any time before that instalment's validBefore, so early payment is fine.
    ///         Works in both modes; in Auth mode the stored authorisation for that k is dropped.
    function payNext(uint256 id) external nonReentrant {
        Plan storage p = _plans[id];
        if (p.status != Status.Active) revert WrongStatus();
        uint8 k = p.paidCount + 1;
        (, uint256 validBefore) = windowOf(id, k, p.start);
        if (block.timestamp >= validBefore) revert WindowClosed();

        uint128 amount = amountOf(id, k);
        delete _sigs[id][k];
        _pull(msg.sender, amount);
        _record(id, k, amount);
    }

    // ------------------------------------------------------------------ default and cancel

    /// @notice Anyone may foreclose once the next instalment's grace has ended unpaid.
    ///         NFT back to the merchant; buyer refunded paid - restock; merchant keeps restock.
    function foreclose(uint256 id) external nonReentrant {
        Plan storage p = _plans[id];
        if (p.status != Status.Active) revert WrongStatus();
        (, uint256 validBefore) = windowOf(id, p.paidCount + 1, p.start);
        if (block.timestamp < validBefore) revert NotDue();
        (uint256 refund, uint256 restock) = _unwind(id, Status.Foreclosed);
        emit Foreclosed(id, refund, restock);
    }

    /// @notice The buyer walks away early. Settles exactly like foreclose.
    function cancel(uint256 id) external nonReentrant {
        Plan storage p = _plans[id];
        if (p.status != Status.Active) revert WrongStatus();
        if (msg.sender != p.buyer) revert NotBuyer();
        (uint256 refund, uint256 restock) = _unwind(id, Status.Cancelled);
        emit Cancelled(id, refund, restock);
    }

    // ------------------------------------------------------------------ views

    function listing(uint256 id) external view returns (Listing memory) {
        return _listings[id];
    }

    function plan(uint256 id) external view returns (Plan memory) {
        return _plans[id];
    }

    function listingCount() external view returns (uint256) {
        return _listingCount;
    }

    function status(uint256 id) external view returns (Status) {
        return _plans[id].status;
    }

    /// @notice The next unpaid instalment of an Active plan; all zeros once settled or not started.
    function nextDue(uint256 id)
        external
        view
        returns (uint8 k, uint128 amount, uint256 validAfter, uint256 validBefore)
    {
        Plan storage p = _plans[id];
        if (p.status != Status.Active) return (0, 0, 0, 0);
        k = p.paidCount + 1;
        amount = amountOf(id, k);
        (validAfter, validBefore) = windowOf(id, k, p.start);
    }

    /// @notice A stored instalment authorisation (zeroed once used, skipped or the plan settles).
    function sigOf(uint256 id, uint8 k) external view returns (Sig memory) {
        return _sigs[id][k];
    }

    /// @dev Listing uses transferFrom, so this hook is only hit by stray safeTransfers.
    ///      Refuse anything from a contract that is not allowed, so it cannot get stuck here.
    function onERC721Received(address, address, uint256, bytes calldata) external view returns (bytes4) {
        if (!nftAllowed[msg.sender]) revert NftNotAllowed();
        return IERC721Receiver.onERC721Received.selector;
    }

    // ------------------------------------------------------------------ internals

    /// @dev start must be within ±START_SLACK of now, and the plan must not begin with
    ///      instalment 1 already due (T3 review I1).
    function _checkStart(uint256 id, uint64 start) internal view {
        if (start > block.timestamp ? start - block.timestamp > START_SLACK : block.timestamp - start > START_SLACK) {
            revert BadPlan();
        }
        if (uint256(start) + _listings[id].interval <= block.timestamp) revert BadPlan();
    }

    function _startPlan(uint256 id, Mode mode, uint64 start) internal {
        Plan storage p = _plans[id];
        p.buyer = msg.sender;
        p.mode = mode;
        p.status = Status.Active;
        p.start = start;
        emit PlanStarted(id, msg.sender, mode, start);
    }

    /// @dev Books payment k (k = 0 is the down payment) and pays off after the last instalment.
    function _record(uint256 id, uint8 k, uint128 amount) internal {
        Plan storage p = _plans[id];
        if (k != 0) p.paidCount = k;
        p.paid += amount;
        emit Paid(id, k, amount, msg.sender);
        if (k == _listings[id].count) _payOff(id);
    }

    /// @dev Pulls tUSD8 from `from` into escrow via allowance.
    function _pull(address from, uint256 amount) internal {
        if (amount != 0) token.safeTransferFrom(from, address(this), amount);
    }

    /// @dev Foreclose / cancel: restock = min(price*restockBps/10000, paid), refund the rest.
    function _unwind(uint256 id, Status outcome) internal returns (uint256 refund, uint256 restock) {
        Listing storage l = _listings[id];
        uint256 paid = _plans[id].paid;
        restock = (uint256(l.price) * l.restockBps) / 10000;
        if (restock > paid) restock = paid;
        refund = paid - restock;
        _settle(id, outcome, l.merchant, restock, 0, refund);
    }

    /// @dev Recovers the signer of payment k's ReceiveWithAuthorization (to = this contract).
    ///      Returns address(0) for malformed signatures instead of reverting.
    function _signer(bytes32 domainSeparator, uint256 id, uint8 k, uint64 start, address from, Sig calldata s)
        internal
        view
        returns (address recovered)
    {
        (uint256 validAfter, uint256 validBefore) = windowOf(id, k, start);
        bytes32 structHash = keccak256(
            abi.encode(
                RECEIVE_WITH_AUTHORIZATION_TYPEHASH,
                from,
                address(this),
                uint256(amountOf(id, k)),
                validAfter,
                validBefore,
                nonceOf(id, k)
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
        (recovered,,) = ECDSA.tryRecover(digest, s.v, s.r, s.s);
    }

    /// @dev Pulls payment k from `from` into escrow with its stored/passed authorisation.
    function _redeem(uint256 id, uint8 k, address from, uint64 start, Sig memory s) internal returns (uint128 amount) {
        amount = amountOf(id, k);
        (uint256 validAfter, uint256 validBefore) = windowOf(id, k, start);
        token.receiveWithAuthorization(
            from, address(this), amount, validAfter, validBefore, nonceOf(id, k), s.v, s.r, s.s
        );
    }

    /// @dev Plan fully paid: merchant gets price - fee, feeRecipient the fee, buyer the NFT.
    function _payOff(uint256 id) internal {
        Listing storage l = _listings[id];
        uint256 fee = (uint256(l.price) * feeBps) / 10000;
        _settle(id, Status.PaidOff, _plans[id].buyer, uint256(l.price) - fee, fee, 0);
        emit PaidOff(id);
    }

    /// @dev Ends a plan in one step: sets the final status, sends the NFT to `nftTo`, and pays
    ///      `toMerchant` / `toFee` / `toBuyer` out of escrow. Shared by payoff, foreclose and
    ///      cancel. Leftover stored authorisations are cleared. State is written before any
    ///      external call.
    function _settle(uint256 id, Status outcome, address nftTo, uint256 toMerchant, uint256 toFee, uint256 toBuyer)
        internal
    {
        Listing storage l = _listings[id];
        Plan storage p = _plans[id];
        p.status = outcome;
        for (uint8 k = p.paidCount + 1; k <= l.count; k++) {
            delete _sigs[id][k];
        }
        _payout(l.merchant, toMerchant);
        _payout(feeRecipient, toFee);
        _payout(p.buyer, toBuyer);
        // transferFrom (not safeTransferFrom) so a recipient without a receiver hook cannot block settlement.
        IERC721(l.nft).transferFrom(address(this), nftTo, l.tokenId);
    }

    /// @dev Sends tUSD8 out of escrow; zero amounts are skipped.
    function _payout(address to, uint256 amount) internal {
        if (amount != 0) token.safeTransfer(to, amount);
    }
}
