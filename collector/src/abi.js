// Hand-written ABI fragments the collector needs. Kept here (not read from artifacts/, which is
// git-ignored) so the collector runs from a plain checkout. Must match contracts/Layby.sol and
// contracts/aa/LaybyAccount.sol.
const LAYBY_ABI = [
  "event PlanStarted(uint256 indexed id, address indexed buyer, uint8 mode, uint64 start)",
  "event Paid(uint256 indexed id, uint8 k, uint128 amount, address by)",
  "event PaidOff(uint256 indexed id)",
  "event Foreclosed(uint256 indexed id, uint256 refund, uint256 restock)",
  "event Cancelled(uint256 indexed id, uint256 refund, uint256 restock)",
  "function nextDue(uint256 id) view returns (uint8 k, uint128 amount, uint256 validAfter, uint256 validBefore)",
  "function status(uint256 id) view returns (uint8)",
  "function plan(uint256 id) view returns (tuple(address buyer, uint8 mode, uint8 status, uint64 start, uint8 paidCount, uint128 paid))",
  "function collect(uint256 id)",
  "function payNext(uint256 id)",
  "function foreclose(uint256 id)",
  "error NotDue()",
  "error WindowClosed()",
  "error WrongStatus()",
  "error BadSignature()",
  "error BadPlan()",
];

const ACCOUNT_ABI = [
  "function execute(address target, uint256 value, bytes data)",
  "function sessionMaxFeePerGas() view returns (uint256)",
  "function sessions(address key, uint256 planId) view returns (tuple(address target, bytes4 selector, uint256 planId, uint48 validAfter, uint48 validUntil, uint16 usesLeft))",
];

const PACKED_OP = "tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)";

const ENTRY_POINT_ABI = [
  `function handleOps(${PACKED_OP}[] ops, address beneficiary)`,
  `function getUserOpHash(${PACKED_OP} op) view returns (bytes32)`,
  "function getNonce(address sender, uint192 key) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)",
  "error FailedOp(uint256 opIndex, string reason)",
  "error FailedOpWithRevert(uint256 opIndex, string reason, bytes inner)",
];

module.exports = { LAYBY_ABI, ACCOUNT_ABI, ENTRY_POINT_ABI };
