// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721URIStorage, ERC721} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";

/// @notice Open-mint demo NFT used as the purchasable item on testnet.
contract DemoPass is ERC721URIStorage {
    uint256 public nextId = 1;

    constructor() ERC721("Layby Demo Pass", "LDP") {}

    function mint(address to, string calldata uri) external returns (uint256 id) {
        id = nextId++;
        _safeMint(to, id);
        _setTokenURI(id, uri);
    }
}
