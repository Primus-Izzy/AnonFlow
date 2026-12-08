# AnonFlow - Technical Design Specification

## System Architecture Overview

AnonFlow follows a modular architecture built on Google Apps Script, with clear separation between data processing, user interface, and privacy protection components.

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    AnonFlow Add-on                          │
├─────────────────────────────────────────────────────────────┤
│  UI Layer (HTML Service)                                   │
│  ┌─────────────────┐ ┌─────────────────┐ ┌──────────────────┐│
│  │  Sidebar UI     │ │  Dialog Boxes   │ │  Progress Views  ││
│  └─────────────────┘ └─────────────────┘ └──────────────────┘│
├─────────────────────────────────────────────────────────────┤
│  Business Logic Layer (Apps Script)                        │
│  ┌─────────────────┐ ┌─────────────────┐ ┌──────────────────┐│
│  │ Anonymization   │ │ Template        │ │  Validation      ││
│  │ Engine          │ │ Manager         │ │  Engine          ││
│  └─────────────────┘ └─────────────────┘ └──────────────────┘│
├─────────────────────────────────────────────────────────────┤
│  Data Processing Layer                                      │
│  ┌─────────────────┐ ┌─────────────────┐ ┌──────────────────┐│
│  │ Scrambler       │ │ Hasher          │ │  Masker          ││
│  │ Module          │ │ Module          │ │  Module          ││
│  └─────────────────┘ └─────────────────┘ └──────────────────┘│
├─────────────────────────────────────────────────────────────┤
│  Data Access Layer                                          │
│  ┌─────────────────┐ ┌─────────────────┐ ┌──────────────────┐│
│  │ Sheet Handler   │ │ Properties      │ │  Export Manager  ││
│  │                 │ │ Manager         │ │                  ││
│  └─────────────────┘ └─────────────────┘ └──────────────────┘│
└─────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────┐
│                  Google Sheets API                          │
│  ┌─────────────────┐ ┌─────────────────┐ ┌──────────────────┐│
│  │ SpreadsheetApp  │ │ Range APIs      │ │  Properties      ││
│  │                 │ │                 │ │  Service         ││
│  └─────────────────┘ └─────────────────┘ └──────────────────┘│
└─────────────────────────────────────────────────────────────┘
```

## Component Design

### 1. Core Anonymization Engine

#### AnonymizationController
**Purpose:** Central orchestrator for anonymization operations
**Responsibilities:**
- Coordinate anonymization workflows
- Manage operation queues and progress tracking
- Handle error recovery and rollback scenarios

```javascript
class AnonymizationController {
  constructor() {
    this.processors = new Map();
    this.templates = new TemplateManager();
    this.validator = new DataValidator();
  }
  
  async executeAnonymization(config) {
    // Implementation details
  }
  
  validateConfiguration(config) {
    // Configuration validation logic
  }
}
```

#### DataScramblerModule
**Purpose:** Randomize and scramble data while preserving relationships
**Key Methods:**
- `scrambleColumn(range, options)` - Scramble data within column
- `scrambleRelated(ranges, preserveRelations)` - Multi-column scrambling
- `generateScrambleMap(data)` - Create reversible scramble mapping

**Algorithm Design:**
- Fisher-Yates shuffle algorithm for randomization
- Relationship preservation through consistent mapping
- Memory-efficient processing for large datasets

#### HashingModule  
**Purpose:** Generate irreversible hash values for sensitive data
**Supported Algorithms:**
- SHA-256 with custom salt
- MD5 for legacy compatibility
- HMAC for keyed hashing
- Deterministic hashing for consistency

```javascript
class HashingModule {
  constructor(algorithm = 'SHA-256', salt = null) {
    this.algorithm = algorithm;
    this.salt = salt || this.generateSalt();
  }
  
  hashValue(input) {
    return Utilities.computeDigest(
      this.algorithm, 
      input + this.salt
    ).map(byte => (byte + 256) % 256);
  }
}
```

#### MaskingModule
**Purpose:** Partially obscure sensitive data while maintaining context
**Masking Patterns:**
- Fixed position masking (first N, last N characters)
- Percentage-based masking
- Format-specific patterns (SSN, credit cards, emails)
- Custom regex-based patterns

### 2. User Interface Components

#### SidebarController
**Purpose:** Main interface for anonymization configuration
**Components:**
- Data source selection panel
- Column mapping interface
- Anonymization method chooser
- Preview and confirmation panel

#### WizardDialogs
**Purpose:** Step-by-step guidance for complex operations
**Dialogs:**
- Initial setup wizard
- Template creation dialog
- Batch processing configuration
- Export options dialog

### 3. Template Management System

#### TemplateManager
**Purpose:** Save, load, and manage anonymization configurations
**Storage Schema:**
```javascript
{
  templateId: "string",
  name: "string", 
  description: "string",
  version: "string",
  columnMappings: [
    {
      columnIndex: number,
      columnName: "string",
      anonymizationType: "scramble|hash|mask|categorize",
      options: {}
    }
  ],
  globalSettings: {},
  metadata: {
    createdDate: Date,
    lastModified: Date,
    author: "string"
  }
}
```

### 4. Data Validation Framework

#### ValidationEngine
**Purpose:** Ensure data integrity before and after anonymization
**Validation Types:**
- Pre-anonymization data quality checks
- Post-anonymization integrity verification
- Privacy protection effectiveness measurement
- Statistical property preservation analysis

#### PrivacyAnalyzer
**Purpose:** Assess re-identification risk and privacy levels
**Metrics:**
- k-anonymity analysis
- l-diversity measurement
- t-closeness evaluation
- Re-identification risk scoring

### 5. Security and Privacy Architecture

#### Security Design Principles
1. **Data Minimization:** Process only necessary data
2. **Purpose Limitation:** Use data only for anonymization
3. **Storage Minimization:** No persistent data storage
4. **Encryption in Transit:** Secure all data transfers
5. **Access Control:** User-based permission management

#### Privacy Protection Mechanisms
- **Differential Privacy:** Add controlled noise to statistical queries
- **k-Anonymity:** Ensure minimum group sizes for identifying attributes
- **Data Lineage:** Track data transformations and dependencies
- **Audit Logging:** Comprehensive activity logging

### 6. Data Processing Pipeline

#### Pipeline Architecture
```
Input Data → Validation → Configuration → Processing → Validation → Output
     │           │            │             │            │         │
     │           ▼            ▼             ▼            ▼         ▼
     │      Quality      Template      Anonymization  Integrity  Export
     │      Checks       Loading       Execution      Checks     Generation
     │           │            │             │            │         │
     ▼           ▼            ▼             ▼            ▼         ▼
Error        Error        Preview       Progress       Error    Success
Handling     Report       Generation    Tracking       Report   Confirmation
```

#### Batch Processing Design
- **Chunk-based Processing:** Handle large datasets in manageable chunks
- **Progress Tracking:** Real-time progress updates for long operations
- **Cancellation Support:** Allow users to cancel long-running operations
- **Memory Management:** Efficient memory usage within Apps Script limits

### 7. Integration Points

#### Google Sheets Integration
- **SpreadsheetApp APIs:** Core spreadsheet manipulation
- **Range Operations:** Efficient data reading and writing
- **Custom Functions:** Formula-based anonymization support
- **Menu Integration:** Seamless add-on menu integration

#### Google Drive Integration
- **File Export:** Save anonymized data to Drive
- **Template Storage:** Store and share templates via Drive
- **Folder Monitoring:** Watch folders for new data files

### 8. Performance Optimization

#### Optimization Strategies
- **Lazy Loading:** Load data only when needed
- **Caching:** Cache frequently used templates and configurations
- **Batch Operations:** Group similar operations for efficiency
- **Algorithm Optimization:** Use efficient algorithms for large datasets

#### Resource Management
- **Memory Monitoring:** Track memory usage during operations
- **Execution Time Limits:** Respect Apps Script time constraints
- **Rate Limiting:** Manage API call quotas effectively

### 9. Error Handling and Recovery

#### Error Handling Strategy
- **Graceful Degradation:** Continue operation with reduced functionality
- **User-Friendly Messages:** Clear error messages with suggested actions
- **Automatic Recovery:** Retry failed operations with exponential backoff
- **Rollback Capabilities:** Undo partial anonymization operations

#### Logging and Debugging
- **Structured Logging:** Consistent log format for debugging
- **Performance Metrics:** Track operation timing and resource usage
- **User Action Tracking:** Log user interactions for support purposes

### 10. Deployment and Configuration

#### Deployment Architecture
- **Google Apps Script Platform:** Cloud-based execution environment
- **Workspace Marketplace:** Distribution and installation
- **OAuth2 Authentication:** Secure user authentication
- **Permission Management:** Granular access control

#### Configuration Management
- **User Preferences:** Store user settings in PropertiesService
- **Global Defaults:** System-wide default configurations
- **Environment Variables:** Environment-specific settings

## API Design

### Core API Methods

```javascript
// Main anonymization API
AnonFlow.anonymizeData({
  sourceRange: Range,
  anonymizationType: 'scramble|hash|mask|categorize',
  options: {},
  outputDestination: 'newSheet|newWorkbook|replace'
});

// Template management API
AnonFlow.TemplateManager.save(templateConfig);
AnonFlow.TemplateManager.load(templateId);
AnonFlow.TemplateManager.list();

// Validation API
AnonFlow.Validator.validateData(range);
AnonFlow.Validator.assessPrivacy(anonymizedRange, originalRange);
```

## Database Schema (PropertiesService)

### User Properties
```javascript
{
  'anonflow.user.preferences': {
    defaultHashAlgorithm: 'SHA-256',
    defaultMaskCharacter: '*',
    showPreview: true,
    confirmOperations: true
  },
  'anonflow.templates.list': ['template1', 'template2'],
  'anonflow.template.{id}': templateObject,
  'anonflow.audit.settings': auditConfiguration
}
```

### Script Properties
```javascript
{
  'anonflow.version': '1.0.0',
  'anonflow.config.global': globalConfiguration,
  'anonflow.stats.usage': usageStatistics
}
```

## Security Considerations

### Data Protection
- No persistent storage of user data
- In-memory processing only
- Secure disposal of temporary data
- Encryption of sensitive configuration data

### Access Control
- OAuth2-based authentication
- Permission-based feature access
- Audit trail for all operations
- Rate limiting for API calls

### Privacy by Design
- Minimal data collection
- Purpose limitation enforcement
- Data retention policies
- User consent management

## Testing Strategy

### Unit Testing
- Individual module functionality
- Algorithm correctness verification
- Error handling validation
- Performance benchmarking

### Integration Testing
- End-to-end workflow testing
- Google Sheets API integration
- Cross-browser compatibility
- Large dataset processing

### Security Testing
- Penetration testing
- Privacy protection validation
- Access control verification
- Data leak prevention

## Monitoring and Analytics

### Performance Monitoring
- Operation execution times
- Memory usage patterns
- Error rates and types
- User engagement metrics

### Privacy Metrics
- Anonymization effectiveness scores
- Re-identification risk assessments
- Compliance validation results
- Data quality measurements