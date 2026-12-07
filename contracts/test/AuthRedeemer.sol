// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC3009} from "../interfaces/IERC3009.sol";

/// @notice Test helper: redeems an EIP-3009 ReceiveWithAuthorization payable to itself
///         (receiveWithAuthorization requires msg.sender == to).
contract AuthRedeemer {
    function redeem(
        IERC3009 token,
        address from,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        token.receiveWithAuthorization(from, address(this), value, validAfter, validBefore, nonce, v, r, s);
    }
}
