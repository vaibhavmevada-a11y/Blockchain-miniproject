// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

/// @title CertificateVerification
/// @notice Stores only privacy-safe certificate proofs, never patient information.
contract CertificateVerification {
    struct Certificate {
        string certificateId;
        bytes32 certificateHash;
        address issuerAddress;
        uint256 timestamp;
        bool isActive;
        bool isRevoked;
    }

    mapping(string => Certificate) public certificates;
    address public owner;
    mapping(address => bool) public authorizedIssuers;

    event CertificateIssued(string indexed certificateId, bytes32 certificateHash, address indexed issuer, uint256 timestamp);
    event CertificateRevoked(string indexed certificateId, address indexed issuer, uint256 timestamp);

    /// @notice Sets the deployer as owner and as the first authorized issuer.
    constructor() {
        owner = msg.sender;
        authorizedIssuers[msg.sender] = true;
    }

    /// @notice Lets the contract owner allow a hospital/issuer address to issue certificates.
    function addIssuer(address _issuer) external {
        require(msg.sender == owner, "Only owner can add issuer");
        require(_issuer != address(0), "Invalid issuer address");
        authorizedIssuers[_issuer] = true;
    }

    /// @notice Saves a new certificate proof and prevents a duplicate ID from overwriting it.
    function issueCertificate(string memory _id, bytes32 _hash) external {
        require(authorizedIssuers[msg.sender], "Caller is not an authorized issuer");
        Certificate storage stored = certificates[_id];
        require(stored.timestamp == 0, "Certificate ID already exists");
        require(bytes(_id).length > 0, "Certificate ID is required");

        stored.certificateId = _id;
        stored.certificateHash = _hash;
        stored.issuerAddress = msg.sender;
        stored.timestamp = block.timestamp;
        stored.isActive = true;
        stored.isRevoked = false;

        emit CertificateIssued(_id, _hash, msg.sender, block.timestamp);
    }

    /// @notice Checks existence/revocation first, then compares the submitted hash to the stored proof.
    function verifyCertificate(string memory _id, bytes32 _hash)
        external
        view
        returns (bool isValid, bool isRevoked, address issuer)
    {
        Certificate storage stored = certificates[_id];
        if (stored.timestamp == 0) return (false, false, address(0));
        if (stored.isRevoked) return (false, true, stored.issuerAddress);
        return (stored.certificateHash == _hash && stored.isActive, false, stored.issuerAddress);
    }

    /// @notice Revokes a certificate; only the account that originally issued it can do this.
    function revokeCertificate(string memory _id) external {
        Certificate storage stored = certificates[_id];
        require(stored.timestamp != 0, "Certificate not found");
        require(msg.sender == stored.issuerAddress, "Only the original issuer can revoke");
        require(!stored.isRevoked, "Certificate is already revoked");

        stored.isRevoked = true;
        stored.isActive = false;
        emit CertificateRevoked(_id, msg.sender, block.timestamp);
    }

    /// @notice Returns every on-chain field for a certificate ID (patient data is never stored here).
    function getCertificate(string memory _id)
        external
        view
        returns (string memory, bytes32, address, uint256, bool, bool)
    {
        Certificate storage stored = certificates[_id];
        return (stored.certificateId, stored.certificateHash, stored.issuerAddress, stored.timestamp, stored.isActive, stored.isRevoked);
    }
}
