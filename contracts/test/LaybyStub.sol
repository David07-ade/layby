// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Test stand-in for Layby with the same two entry points the account lane needs.
contract LaybyStub {
    uint256 public constant DOWN = 250_000;
    uint256 public constant INSTALMENT = 100_000;

    IERC20 public immutable token;
    mapping(uint256 => uint256) public paidCount;

    event Paid(uint256 indexed id, uint256 k, uint256 amount, address payer);

    constructor(IERC20 token_) {
        token = token_;
    }

    function checkout(uint256 id, uint64 start) external {
        (id, start);
        require(token.transferFrom(msg.sender, address(this), DOWN), "transfer failed");
    }

    function payNext(uint256 id) external {
        uint256 k = ++paidCount[id];
        require(token.transferFrom(msg.sender, address(this), INSTALMENT), "transfer failed");
        emit Paid(id, k, INSTALMENT, msg.sender);
    }
}
