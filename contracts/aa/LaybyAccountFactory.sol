// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Create2} from "@openzeppelin/contracts/utils/Create2.sol";
import {LaybyAccount} from "./LaybyAccount.sol";

/// @title LaybyAccountFactory
/// @notice Deploys LaybyAccounts with CREATE2 so the address is known before deployment.
///         Usable as an ERC-4337 initCode factory.
contract LaybyAccountFactory {
    address public immutable entryPoint;

    constructor(address entryPoint_) {
        entryPoint = entryPoint_;
    }

    /// @notice Deploys the account, or returns it if it already exists.
    function createAccount(address owner, uint256 salt) external returns (LaybyAccount) {
        address addr = getAddress(owner, salt);
        if (addr.code.length != 0) return LaybyAccount(payable(addr));
        return new LaybyAccount{salt: _salt(owner, salt)}(entryPoint, owner);
    }

    /// @notice Counterfactual address for (owner, salt). In ethers v6 call it via
    ///         `factory.getFunction("getAddress")(owner, salt)` (Contract.getAddress is reserved).
    function getAddress(address owner, uint256 salt) public view returns (address) {
        bytes32 codeHash = keccak256(abi.encodePacked(type(LaybyAccount).creationCode, abi.encode(entryPoint, owner)));
        return Create2.computeAddress(_salt(owner, salt), codeHash);
    }

    function _salt(address owner, uint256 salt) private pure returns (bytes32) {
        return keccak256(abi.encode(owner, salt));
    }
}
