// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract RecordAnchor {
    struct Anchor {
        string cid;
        bytes32 contentHash;
        address anchorer;
        uint256 timestamp;
    }

    mapping(bytes32 => Anchor) public anchors;

    event RecordAnchored(
        bytes32 indexed recordId,
        string cid,
        bytes32 indexed contentHash,
        address indexed anchorer
    );

    function anchorRecord(
        bytes32 recordId,
        string calldata cid,
        bytes32 contentHash
    ) external {
        require(bytes(cid).length > 0, "CID required");
        require(anchors[recordId].timestamp == 0, "Record already anchored");

        anchors[recordId] = Anchor({
            cid: cid,
            contentHash: contentHash,
            anchorer: msg.sender,
            timestamp: block.timestamp
        });

        emit RecordAnchored(recordId, cid, contentHash, msg.sender);
    }
}
