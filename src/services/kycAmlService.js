const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const Transaction = require('../models/Transaction');
const logger = require('../utils/logger');
const axios = require('axios');
const crypto = require('crypto');

class KYCAMLService {
  constructor() {
    this.riskScoreThresholds = {
      LOW: 25,
      MEDIUM: 50,
      HIGH: 75,
      CRITICAL: 90
    };
    
    this.sanctionsLists = new Set(); // Would be populated from external sources
    this.pepLists = new Set(); // Politically Exposed Persons
    this.highRiskCountries = new Set(['AF', 'IR', 'KP', 'SY']); // ISO country codes
  }

  /**
   * Perform comprehensive KYC verification
   */
  async performKYCVerification(userId, documents) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      const verificationResult = {
        userId,
        status: 'pending',
        riskScore: 0,
        checks: {},
        documents: [],
        issues: [],
        recommendations: []
      };

      // Document verification
      for (const doc of documents) {
        const docResult = await this.verifyDocument(doc);
        verificationResult.documents.push(docResult);
        verificationResult.checks[`document_${doc.type}`] = docResult.status;
        
        if (docResult.status === 'failed') {
          verificationResult.issues.push(`Document verification failed: ${doc.type}`);
        }
      }

      // Identity verification
      const identityCheck = await this.verifyIdentity(user, documents);
      verificationResult.checks.identity = identityCheck.status;
      verificationResult.riskScore += identityCheck.riskScore;

      // Address verification
      const addressCheck = await this.verifyAddress(user, documents);
      verificationResult.checks.address = addressCheck.status;
      verificationResult.riskScore += addressCheck.riskScore;

      // Sanctions screening
      const sanctionsCheck = await this.screenSanctions(user);
      verificationResult.checks.sanctions = sanctionsCheck.status;
      verificationResult.riskScore += sanctionsCheck.riskScore;

      // PEP screening
      const pepCheck = await this.screenPEP(user);
      verificationResult.checks.pep = pepCheck.status;
      verificationResult.riskScore += pepCheck.riskScore;

      // Geolocation risk assessment
      const geoRisk = await this.assessGeolocationRisk(user);
      verificationResult.checks.geolocation = geoRisk.status;
      verificationResult.riskScore += geoRisk.riskScore;

      // Determine final status
      verificationResult.status = this.determineKYCStatus(verificationResult);

      // Update user record
      await this.updateUserKYCStatus(userId, verificationResult);

      // Log KYC activity
      await ActivityLog.create({
        userId,
        action: 'kyc_verification_completed',
        details: {
          status: verificationResult.status,
          riskScore: verificationResult.riskScore,
          checks: verificationResult.checks
        },
        severity: verificationResult.status === 'approved' ? 'low' : 'medium',
        category: 'authentication'
      });

      logger.info(`KYC verification completed for user ${user.email}: ${verificationResult.status}`);
      
      return verificationResult;

    } catch (error) {
      logger.error('Error in KYC verification:', error);
      throw error;
    }
  }

  /**
   * Verify document authenticity and extract data
   */
  async verifyDocument(document) {
    try {
      const result = {
        type: document.type,
        status: 'pending',
        extractedData: {},
        confidence: 0,
        issues: []
      };

      // Document type validation
      const validTypes = ['passport', 'drivers_license', 'national_id', 'proof_of_address'];
      if (!validTypes.includes(document.type)) {
        result.status = 'failed';
        result.issues.push('Invalid document type');
        return result;
      }

      // Basic document checks
      if (!document.url || !document.uploadedAt) {
        result.status = 'failed';
        result.issues.push('Missing document data');
        return result;
      }

      // Simulate document verification (in production, use OCR/AI services)
      result.extractedData = await this.extractDocumentData(document);
      result.confidence = this.calculateDocumentConfidence(document, result.extractedData);

      // Determine status based on confidence
      if (result.confidence >= 0.8) {
        result.status = 'approved';
      } else if (result.confidence >= 0.6) {
        result.status = 'manual_review';
        result.issues.push('Low confidence score, requires manual review');
      } else {
        result.status = 'failed';
        result.issues.push('Document verification failed');
      }

      return result;

    } catch (error) {
      logger.error('Error verifying document:', error);
      return {
        type: document.type,
        status: 'failed',
        issues: ['Document verification error']
      };
    }
  }

  /**
   * Verify user identity against documents
   */
  async verifyIdentity(user, documents) {
    const result = {
      status: 'pending',
      riskScore: 0,
      matches: {},
      issues: []
    };

    try {
      // Find identity documents
      const identityDocs = documents.filter(doc => 
        ['passport', 'drivers_license', 'national_id'].includes(doc.type)
      );

      if (identityDocs.length === 0) {
        result.status = 'failed';
        result.issues.push('No identity documents provided');
        result.riskScore = 50;
        return result;
      }

      // Extract and compare names
      for (const doc of identityDocs) {
        const extractedData = await this.extractDocumentData(doc);
        
        if (extractedData.firstName && extractedData.lastName) {
          const nameMatch = this.compareNames(
            `${user.firstName} ${user.lastName}`,
            `${extractedData.firstName} ${extractedData.lastName}`
          );
          
          result.matches[`name_${doc.type}`] = nameMatch;
          
          if (nameMatch < 0.8) {
            result.issues.push(`Name mismatch in ${doc.type}`);
            result.riskScore += 20;
          }
        }

        // Date of birth verification
        if (extractedData.dateOfBirth && user.dateOfBirth) {
          const dobMatch = this.compareDates(user.dateOfBirth, extractedData.dateOfBirth);
          result.matches[`dob_${doc.type}`] = dobMatch;
          
          if (!dobMatch) {
            result.issues.push(`Date of birth mismatch in ${doc.type}`);
            result.riskScore += 15;
          }
        }
      }

      // Determine status
      if (result.issues.length === 0) {
        result.status = 'approved';
      } else if (result.riskScore < 30) {
        result.status = 'manual_review';
      } else {
        result.status = 'failed';
      }

      return result;

    } catch (error) {
      logger.error('Error in identity verification:', error);
      return {
        status: 'failed',
        riskScore: 50,
        issues: ['Identity verification error']
      };
    }
  }

  /**
   * Verify user address
   */
  async verifyAddress(user, documents) {
    const result = {
      status: 'pending',
      riskScore: 0,
      issues: []
    };

    try {
      const addressDocs = documents.filter(doc => doc.type === 'proof_of_address');
      
      if (addressDocs.length === 0) {
        result.status = 'failed';
        result.issues.push('No proof of address provided');
        result.riskScore = 30;
        return result;
      }

      // Verify address documents are recent (within 3 months)
      const threeMonthsAgo = new Date();
      threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);

      for (const doc of addressDocs) {
        const extractedData = await this.extractDocumentData(doc);
        
        if (extractedData.issueDate) {
          const issueDate = new Date(extractedData.issueDate);
          if (issueDate < threeMonthsAgo) {
            result.issues.push('Address document is too old');
            result.riskScore += 10;
          }
        }

        // Compare addresses (simplified)
        if (user.address && extractedData.address) {
          const addressMatch = this.compareAddresses(user.address, extractedData.address);
          if (addressMatch < 0.7) {
            result.issues.push('Address mismatch');
            result.riskScore += 20;
          }
        }
      }

      result.status = result.issues.length === 0 ? 'approved' : 
                     result.riskScore < 25 ? 'manual_review' : 'failed';

      return result;

    } catch (error) {
      logger.error('Error in address verification:', error);
      return {
        status: 'failed',
        riskScore: 30,
        issues: ['Address verification error']
      };
    }
  }

  /**
   * Screen against sanctions lists
   */
  async screenSanctions(user) {
    const result = {
      status: 'approved',
      riskScore: 0,
      matches: [],
      issues: []
    };

    try {
      const fullName = `${user.firstName} ${user.lastName}`.toLowerCase();
      
      // Check against sanctions lists (simplified)
      if (this.sanctionsLists.has(fullName)) {
        result.status = 'failed';
        result.riskScore = 100;
        result.matches.push(fullName);
        result.issues.push('Match found in sanctions list');
      }

      // Additional fuzzy matching would be implemented here
      
      return result;

    } catch (error) {
      logger.error('Error in sanctions screening:', error);
      return {
        status: 'manual_review',
        riskScore: 25,
        issues: ['Sanctions screening error']
      };
    }
  }

  /**
   * Screen for Politically Exposed Persons
   */
  async screenPEP(user) {
    const result = {
      status: 'approved',
      riskScore: 0,
      matches: [],
      issues: []
    };

    try {
      const fullName = `${user.firstName} ${user.lastName}`.toLowerCase();
      
      if (this.pepLists.has(fullName)) {
        result.status = 'manual_review';
        result.riskScore = 40;
        result.matches.push(fullName);
        result.issues.push('Potential PEP match - requires enhanced due diligence');
      }

      return result;

    } catch (error) {
      logger.error('Error in PEP screening:', error);
      return {
        status: 'manual_review',
        riskScore: 20,
        issues: ['PEP screening error']
      };
    }
  }

  /**
   * Assess geolocation-based risk
   */
  async assessGeolocationRisk(user) {
    const result = {
      status: 'approved',
      riskScore: 0,
      issues: []
    };

    try {
      // Check if user is from high-risk country
      if (user.country && this.highRiskCountries.has(user.country)) {
        result.status = 'manual_review';
        result.riskScore = 30;
        result.issues.push('User from high-risk jurisdiction');
      }

      return result;

    } catch (error) {
      logger.error('Error in geolocation risk assessment:', error);
      return {
        status: 'approved',
        riskScore: 0,
        issues: []
      };
    }
  }

  /**
   * Determine final KYC status
   */
  determineKYCStatus(verificationResult) {
    const { riskScore, checks, issues } = verificationResult;

    // Critical failures
    if (checks.sanctions === 'failed' || riskScore >= this.riskScoreThresholds.CRITICAL) {
      return 'rejected';
    }

    // High risk - manual review required
    if (riskScore >= this.riskScoreThresholds.HIGH || issues.length > 3) {
      return 'manual_review';
    }

    // Check if all required checks passed
    const requiredChecks = ['identity', 'address', 'sanctions'];
    const allPassed = requiredChecks.every(check => 
      checks[check] === 'approved' || checks[check] === 'manual_review'
    );

    if (allPassed && riskScore < this.riskScoreThresholds.MEDIUM) {
      return 'approved';
    }

    return 'manual_review';
  }

  /**
   * Update user KYC status
   */
  async updateUserKYCStatus(userId, verificationResult) {
    const updateData = {
      kycStatus: verificationResult.status,
      kycLevel: this.determineKYCLevel(verificationResult),
      riskScore: verificationResult.riskScore,
      kycCompletedAt: verificationResult.status === 'approved' ? new Date() : null,
      kycDocuments: verificationResult.documents.map(doc => ({
        type: doc.type,
        status: doc.status,
        verifiedAt: doc.status === 'approved' ? new Date() : null
      }))
    };

    await User.findByIdAndUpdate(userId, updateData);
  }

  /**
   * Determine KYC level based on verification result
   */
  determineKYCLevel(verificationResult) {
    if (verificationResult.status === 'approved' && verificationResult.riskScore < 20) {
      return 3; // Full KYC
    } else if (verificationResult.status === 'approved') {
      return 2; // Standard KYC
    } else {
      return 1; // Basic KYC
    }
  }

  // Helper methods
  async extractDocumentData(document) {
    // Simulate OCR/AI document extraction
    return {
      firstName: 'John',
      lastName: 'Doe',
      dateOfBirth: '1990-01-01',
      address: '123 Main St',
      issueDate: new Date().toISOString()
    };
  }

  calculateDocumentConfidence(document, extractedData) {
    // Simulate confidence calculation
    return Math.random() * 0.4 + 0.6; // 0.6 to 1.0
  }

  compareNames(name1, name2) {
    // Simplified name comparison
    return name1.toLowerCase() === name2.toLowerCase() ? 1.0 : 0.5;
  }

  compareDates(date1, date2) {
    return new Date(date1).getTime() === new Date(date2).getTime();
  }

  compareAddresses(addr1, addr2) {
    // Simplified address comparison
    return addr1.toLowerCase().includes(addr2.toLowerCase()) ? 0.8 : 0.3;
  }
}

module.exports = new KYCAMLService();
