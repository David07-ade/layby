// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {PackedUserOperation} from "./PackedUserOperation.sol";

/// @title LaybyAccount
/// @notice Minimal ERC-4337 v0.7 smart account. The owner can do anything; a session key can only
///         call one selector on one target for one plan id, a limited number of times, inside a
///         time window. Layby uses it to let a key pay exactly one instalment at a time.
///         Sessions are keyed by (key, planId), so one collector key can hold a separate
///         session for every plan the account is paying.
contract LaybyAccount {
    struct Session {
        address target;
        bytes4 selector;
        uint256 planId;
        uint48 validAfter;
        uint48 validUntil;
        uint16 usesLeft;
    }

    uint256 internal constant SIG_VALIDATION_FAILED = 1;

    /// @notice Gas caps for session-key ops, so a leaked key can't burn the account's deposit on gas.
    uint256 public constant SESSION_MAX_VERIFICATION_GAS = 500_000;
    uint256 public constant SESSION_MAX_CALL_GAS = 500_000;
    uint256 public constant SESSION_MAX_PRE_VERIFICATION_GAS = 100_000;

    address public immutable entryPoint;
    address public immutable owner;

    /// @notice Highest maxFeePerGas a session-key op may set (default 10 gwei; Aevum runs ~1 gwei).
    uint256 public sessionMaxFeePerGas = 10 gwei;

    mapping(address => mapping(uint256 => Session)) private _sessions;

    event SessionAdded(address indexed key, uint256 indexed planId, uint48 validUntil, uint16 uses);
    event SessionRevoked(address indexed key, uint256 indexed planId);
    event SessionMaxFeePerGasSet(uint256 maxFeePerGas);

    error NotAllowed();
    error BadSession();
    error LengthMismatch();

    modifier onlyEntryPoint() {
        if (msg.sender != entryPoint) revert NotAllowed();
        _;
    }

    modifier onlyEntryPointOrOwner() {
        if (msg.sender != entryPoint && msg.sender != owner) revert NotAllowed();
        _;
    }

    modifier onlyOwnerOrSelf() {
        if (msg.sender != owner && msg.sender != address(this)) revert NotAllowed();
        _;
    }

    constructor(address entryPoint_, address owner_) {
        entryPoint = entryPoint_;
        owner = owner_;
    }

    receive() external payable {}

    // ---------------------------------------------------------------- execution

    function execute(address target, uint256 value, bytes calldata data) external onlyEntryPointOrOwner {
        _call(target, value, data);
    }

    function executeBatch(address[] calldata targets, bytes[] calldata datas) external onlyEntryPointOrOwner {
        if (targets.length != datas.length) revert LengthMismatch();
        for (uint256 i; i < targets.length; ++i) {
            _call(targets[i], 0, datas[i]);
        }
    }

    function _call(address target, uint256 value, bytes calldata data) private {
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
    }

    // ---------------------------------------------------------------- sessions

    function addSession(address key, Session calldata s) external onlyOwnerOrSelf {
        if (
            key == address(0) || s.target == address(0) || s.target == address(this) || s.target == entryPoint
                || s.usesLeft == 0 || (s.validUntil != 0 && s.validUntil <= s.validAfter)
        ) revert BadSession();
        _sessions[key][s.planId] = s;
        emit SessionAdded(key, s.planId, s.validUntil, s.usesLeft);
    }

    function setSessionMaxFeePerGas(uint256 maxFeePerGas) external onlyOwnerOrSelf {
        sessionMaxFeePerGas = maxFeePerGas;
        emit SessionMaxFeePerGasSet(maxFeePerGas);
    }

    function revokeSession(address key, uint256 planId) external onlyOwnerOrSelf {
        delete _sessions[key][planId];
        emit SessionRevoked(key, planId);
    }

    function sessions(address key, uint256 planId) external view returns (Session memory) {
        return _sessions[key][planId];
    }

    // ---------------------------------------------------------------- ERC-4337

    function validateUserOp(PackedUserOperation calldata op, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        onlyEntryPoint
        returns (uint256 validationData)
    {
        validationData = _validate(op, userOpHash);
        if (missingAccountFunds != 0) {
            // Failure is ignored on purpose: the EntryPoint checks the deposit itself.
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            (ok);
        }
    }

    function _validate(PackedUserOperation calldata op, bytes32 userOpHash) private returns (uint256) {
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(userOpHash);
        bytes calldata sig = op.signature;

        if (sig.length == 65) {
            (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, sig);
            return (err == ECDSA.RecoverError.NoError && signer == owner) ? 0 : SIG_VALIDATION_FAILED;
        }
        if (sig.length != 85) return SIG_VALIDATION_FAILED;

        address key = address(bytes20(sig[:20]));
        (address recovered, ECDSA.RecoverError rerr,) = ECDSA.tryRecover(digest, sig[20:]);
        if (rerr != ECDSA.RecoverError.NoError || recovered != key) return SIG_VALIDATION_FAILED;

        (bool shaped, uint256 planId) = _planIdOf(op.callData);
        if (!shaped) return SIG_VALIDATION_FAILED;
        Session storage s = _sessions[key][planId];
        if (s.usesLeft == 0) return SIG_VALIDATION_FAILED;
        if (!_gasAllowed(op)) return SIG_VALIDATION_FAILED;
        if (!_callAllowed(op.callData, s.target, s.selector, s.planId)) return SIG_VALIDATION_FAILED;

        s.usesLeft -= 1;
        return _packValidationData(false, s.validUntil, s.validAfter);
    }

    /// @dev Session ops: no paymaster, gas limits and fee capped (v0.7 packing: hi 128 | lo 128).
    function _gasAllowed(PackedUserOperation calldata op) private view returns (bool) {
        if (op.paymasterAndData.length != 0) return false;
        uint256 limits = uint256(op.accountGasLimits);
        if (limits >> 128 > SESSION_MAX_VERIFICATION_GAS) return false; // verificationGasLimit
        if (uint128(limits) > SESSION_MAX_CALL_GAS) return false; // callGasLimit
        if (op.preVerificationGas > SESSION_MAX_PRE_VERIFICATION_GAS) return false;
        return uint128(uint256(op.gasFees)) <= sessionMaxFeePerGas; // maxFeePerGas (low half)
    }

    /// @dev Finds the inner call data of `execute(target, value, data)`, following the ABI offset
    ///      exactly as the decoder in `execute` will, so what is checked is what runs.
    ///      Returns ok=false unless the shape is valid and data holds at least selector ++ word.
    function _innerData(bytes calldata cd) private pure returns (bool ok, uint256 start) {
        if (cd.length < 100 || bytes4(cd[:4]) != this.execute.selector) return (false, 0);
        uint256 off = uint256(bytes32(cd[68:100]));
        if (off > cd.length) return (false, 0); // overflow guard
        uint256 lenPos = 4 + off;
        if (lenPos + 32 > cd.length) return (false, 0);
        uint256 dlen = uint256(bytes32(cd[lenPos:lenPos + 32]));
        start = lenPos + 32;
        if (dlen < 36 || dlen > cd.length || start + dlen > cd.length) return (false, 0);
        ok = true;
    }

    /// @dev The plan id a session op is for: the first argument of the inner call.
    function _planIdOf(bytes calldata cd) private pure returns (bool ok, uint256 planId) {
        uint256 start;
        (ok, start) = _innerData(cd);
        if (ok) planId = uint256(bytes32(cd[start + 4:start + 36]));
    }

    /// @dev Accepts only `execute(target, 0, data)` where data = selector ++ planId ++ ...
    function _callAllowed(bytes calldata cd, address target, bytes4 selector, uint256 planId)
        private
        pure
        returns (bool)
    {
        (bool ok, uint256 start) = _innerData(cd);
        if (!ok) return false;
        if (uint256(bytes32(cd[4:36])) != uint256(uint160(target))) return false; // also rejects dirty bits
        if (uint256(bytes32(cd[36:68])) != 0) return false; // no value
        if (bytes4(cd[start:start + 4]) != selector) return false;
        return uint256(bytes32(cd[start + 4:start + 36])) == planId;
    }

    function _packValidationData(bool sigFailed, uint48 validUntil, uint48 validAfter) internal pure returns (uint256) {
        return (sigFailed ? 1 : 0) | (uint256(validUntil) << 160) | (uint256(validAfter) << 208);
    }
}
