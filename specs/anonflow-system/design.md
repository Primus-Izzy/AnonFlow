# AnonFlow Technical Design Document

## 1. System Architecture Overview

### 1.1 High-Level Architecture
AnonFlow follows a layered architecture designed for Google Sheets integration:

```
┌─────────────────────────────────────────────────────────────┐
│                     Google Sheets UI                        │
├─────────────────────────────────────────────────────────────┤
│                   AnonFlow Sidebar                         │
│  ┌───────────────┐ ┌───────────────┐ ┌─────────────────┐   │
│  │   Wizard UI   │ │  Preview UI   │ │   Config UI     │   │
│  └───────────────┘ └───────────────┘ └─────────────────┘   │
├─────────────────────────────────────────────────────────────┤
│                    Apps Script Backend                      │
│  ┌───────────────┐ ┌───────────────┐ ┌─────────────────┐   │
│  │ Anonymization │ │   Detection   │ │    Validation   │   │
│  │    Engine     │ │    Service    │ │    Service      │   │
│  └───────────────┘ └───────────────┘ └─────────────────┘   │
│  ┌───────────────┐ ┌───────────────┐ ┌─────────────────┐   │
│  │   Template    │ │     Audit     │ │     Security    │   │
│  │   Manager     │ │   Logger      │ │    Manager      │   │
│  └───────────────┘ └───────────────┘ └─────────────────┘   │
├─────────────────────────────────────────────────────────────┤
│                      Data Layer                             │
│  ┌───────────────┐ ┌───────────────┐ ┌─────────────────┐   │
│  │ Source Sheet  │ │  Target Sheet │ │   Properties    │   │
│  │     Data      │ │     Data      │ │    Storage      │   │
│  └───────────────┘ └───────────────┘ └─────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### 1.2 Core Components

#### Frontend Layer
- **Wizard UI**: Step-by-step anonymization workflow
- **Preview UI**: Before/after data comparison
- **Configuration UI**: Settings and template management

#### Backend Services
- **Anonymization Engine**: Core data transformation logic
- **Detection Service**: PII identification and classification
- **Validation Service**: Data quality and integrity checks
- **Template Manager**: Rule template storage and management
- **Audit Logger**: Compliance and tracking system
- **Security Manager**: Access control and encryption

#### Data Layer
- **Google Sheets API**: Native spreadsheet operations
- **PropertiesService**: Configuration and template storage
- **Temporary Processing**: In-memory data handling

## 2. Detailed Component Design

### 2.1 Anonymization Engine

```javascript
class AnonymizationEngine {
  // Core anonymization methods
  scrambleData(range, options)
  hashData(range, algorithm, salt)
  maskData(range, pattern, maskChar)
  categorizeData(range, mappingRules)
  
  // Batch processing
  processBatch(operations, chunkSize)
  
  // Quality preservation
  validateStatisticalProperties(original, anonymized)
}
```

**Responsibilities:**
- Execute all anonymization algorithms
- Manage batch processing for large datasets
- Preserve data types and formats
- Maintain statistical properties where required

**Key Algorithms:**
- **Fisher-Yates Shuffle**: For data scrambling
- **SHA-256/MD5 Hashing**: For irreversible anonymization
- **Regular Expression Matching**: For pattern-based masking
- **Range Mapping**: For categorical anonymization

### 2.2 PII Detection Service

```javascript
class PIIDetectionService {
  // Detection methods
  detectEmails(range)
  detectPhoneNumbers(range)
  detectSSNs(range)
  detectNames(range, nameDatabase)
  detectAddresses(range)
  
  // Analysis
  generateDetectionReport(sheet)
  calculateConfidenceScore(match, context)
  
  // Configuration
  updateDetectionPatterns(customPatterns)
}
```

**Detection Patterns:**
- **Email**: `/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/`
- **Phone**: `/(\+?1[-.\s]?)?(\(?[0-9]{3}\)?[-.\s]?)?[0-9]{3}[-.\s]?[0-9]{4}/`
- **SSN**: `/\b\d{3}-?\d{2}-?\d{4}\b/`
- **Credit Card**: `/\b(?:\d{4}[-\s]?){3}\d{4}\b/`

### 2.3 Data Validation Service

```javascript
class DataValidationService {
  // Quality checks
  validateDataTypes(original, anonymized)
  checkStatisticalProperties(original, anonymized)
  verifyDataCompleteness(range)
  detectDuplicates(range)
  
  // Integrity verification
  validateAnonymizationQuality(original, anonymized, method)
  generateQualityReport(validationResults)
}
```

**Validation Metrics:**
- **Type Consistency**: Data types preserved after anonymization
- **Statistical Similarity**: Mean, median, distribution preservation
- **Completeness**: No data loss during processing
- **Uniqueness**: Appropriate handling of duplicate values

### 2.4 Template Management System

```javascript
class TemplateManager {
  // Template operations
  createTemplate(name, description, rules)
  saveTemplate(template)
  loadTemplate(templateId)
  deleteTemplate(templateId)
  
  // Template application
  applyTemplate(templateId, targetRange)
  validateTemplate(template, targetData)
  
  // Sharing and collaboration
  exportTemplate(templateId, format)
  importTemplate(templateData)
}
```

**Template Structure:**
```json
{
  "id": "template_uuid",
  "name": "HR Data Anonymization",
  "description": "Standard template for employee data",
  "version": "1.0",
  "created": "2024-01-01T00:00:00Z",
  "rules": [
    {
      "column": "A",
      "method": "hash",
      "parameters": {"algorithm": "SHA-256", "salt": "hr_salt"}
    },
    {
      "column": "B", 
      "method": "mask",
      "parameters": {"pattern": "***-**-{last4}", "maskChar": "*"}
    }
  ]
}
```

### 2.5 Security Architecture

```javascript
class SecurityManager {
  // Access control
  validateUserPermissions(user, operation)
  checkSheetAccess(sheetId, user)
  
  // Encryption
  encryptSensitiveData(data, key)
  decryptSensitiveData(encryptedData, key)
  
  // Audit trail
  logSecurityEvent(event, user, timestamp)
  generateSecurityReport()
}
```

**Security Measures:**
- **Data Encryption**: AES-256 for sensitive temporary data
- **Access Control**: Role-based permissions
- **Audit Logging**: Comprehensive security event tracking
- **Data Residency**: All processing within Google's infrastructure

## 3. Data Models

### 3.1 Anonymization Job
```javascript
const AnonymizationJob = {
  id: String,              // Unique job identifier
  userId: String,          // User who created the job
  sheetId: String,         // Source spreadsheet ID
  sourceRange: String,     // Range to anonymize (A1:Z100)
  targetSheetId: String,   // Destination sheet ID
  operations: Array,       // List of anonymization operations
  status: String,          // pending, running, completed, failed
  created: Date,           // Job creation timestamp
  started: Date,           // Job start timestamp
  completed: Date,         // Job completion timestamp
  progress: Number,        // Completion percentage (0-100)
  errors: Array,           // List of errors encountered
  metadata: Object         // Additional job information
};
```

### 3.2 Anonymization Operation
```javascript
const AnonymizationOperation = {
  id: String,              // Unique operation identifier
  type: String,            // scramble, hash, mask, categorize
  column: String,          // Target column (A, B, C, etc.)
  range: String,           // Specific range if not full column
  parameters: Object,      // Method-specific parameters
  priority: Number,        // Execution order (1-100)
  dependencies: Array,     // Operations that must complete first
  validation: Object       // Validation rules for this operation
};
```

### 3.3 PII Detection Result
```javascript
const PIIDetectionResult = {
  id: String,              // Unique detection result ID
  sheetId: String,         // Source sheet ID
  cell: String,            // Cell address (A1, B2, etc.)
  piiType: String,         // email, phone, ssn, name, address
  value: String,           // Detected PII value (truncated for security)
  confidence: Number,      // Confidence score (0.0-1.0)
  context: String,         // Surrounding context for validation
  suggested: String,       // Suggested anonymization method
  reviewed: Boolean,       // Whether human reviewed
  approved: Boolean        // Whether approved for anonymization
};
```

## 4. Error Handling Strategy

### 4.1 Error Categories

#### Runtime Errors
- **Memory Limits**: Handle large dataset processing
- **Execution Timeout**: Implement chunked processing
- **API Limits**: Rate limiting and retry logic

#### Data Errors
- **Format Inconsistencies**: Robust type conversion
- **Missing Values**: Configurable handling strategies  
- **Invalid Ranges**: Range validation and correction

#### User Errors
- **Invalid Selections**: Clear validation messages
- **Permission Issues**: Graceful permission checking
- **Configuration Errors**: Template validation

### 4.2 Error Recovery Mechanisms

```javascript
class ErrorHandler {
  // Retry logic
  retryWithBackoff(operation, maxRetries = 3)
  
  // Fallback strategies
  handleMemoryLimit(operation, data)
  handleTimeoutError(operation, progress)
  
  // User communication
  displayUserFriendlyError(error)
  provideRecoveryOptions(error)
}
```

## 5. Performance Optimization

### 5.1 Processing Strategies

#### Batch Processing
- **Chunk Size**: Dynamically adjusted based on data complexity
- **Memory Management**: Streaming processing for large datasets
- **Progress Tracking**: Real-time progress updates

#### Caching
- **Template Caching**: Store frequently used templates in memory
- **Pattern Caching**: Cache compiled regular expressions
- **Result Caching**: Cache intermediate processing results

### 5.2 Memory Management

```javascript
class MemoryManager {
  // Memory monitoring
  getCurrentMemoryUsage()
  checkMemoryAvailability(requiredMemory)
  
  // Garbage collection
  clearTemporaryData()
  releaseUnusedResources()
  
  // Streaming processing
  processInChunks(data, chunkSize, processor)
}
```

## 6. Testing Strategy

### 6.1 Unit Testing
- **Component Testing**: Each service and utility class
- **Algorithm Testing**: Anonymization algorithm correctness
- **Edge Case Testing**: Boundary conditions and error cases

### 6.2 Integration Testing
- **Google Sheets API**: Full integration testing
- **End-to-End Workflows**: Complete anonymization processes
- **Template System**: Template creation and application

### 6.3 Performance Testing
- **Load Testing**: Large dataset processing
- **Stress Testing**: Memory and execution limits
- **Benchmark Testing**: Algorithm performance comparison

## 7. Deployment Architecture

### 7.1 Google Apps Script Deployment

```javascript
// Deployment configuration
const DeploymentConfig = {
  version: "1.0.0",
  permissions: [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/script.storage"
  ],
  dependencies: [
    "HTML Service",
    "Properties Service", 
    "Utilities Service"
  ],
  triggers: [
    {
      type: "onOpen",
      function: "initializeAnonFlow"
    }
  ]
};
```

### 7.2 Version Management
- **Semantic Versioning**: Major.Minor.Patch format
- **Backward Compatibility**: Support for previous template versions
- **Migration Scripts**: Automated data migration between versions

## 8. Monitoring and Analytics

### 8.1 Performance Monitoring
- **Processing Time**: Track anonymization operation duration
- **Memory Usage**: Monitor memory consumption patterns
- **Error Rates**: Track and analyze error frequency

### 8.2 Usage Analytics
- **Feature Usage**: Track most used anonymization methods
- **User Engagement**: Monitor user interaction patterns
- **Success Rates**: Measure anonymization completion rates

## 9. Compliance and Privacy

### 9.1 Data Protection
- **Data Minimization**: Process only necessary data
- **Purpose Limitation**: Use data only for anonymization
- **Storage Limitation**: No permanent data storage

### 9.2 Regulatory Compliance
- **GDPR Compliance**: Right to erasure, data portability
- **HIPAA Compliance**: Healthcare data protection standards
- **CCPA Compliance**: California privacy rights

This technical design provides a comprehensive foundation for building a robust, scalable, and compliant data anonymization system within the Google Sheets ecosystem.