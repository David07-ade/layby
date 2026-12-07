// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PackedUserOperation} from "./PackedUserOperation.sol";

/// @notice The slice of the ERC-4337 v0.7 EntryPoint that Layby uses (written from the spec, MIT).
interface IEntryPointMin {
    function handleOps(PackedUserOperation[] calldata ops, address payable beneficiary) external;

    function getUserOpHash(PackedUserOperation calldata userOp) external view returns (bytes32);

    function getNonce(address sender, uint192 key) external view returns (uint256 nonce);

    function depositTo(address account) external payable;

    function balanceOf(address account) external view returns (uint256);
}
