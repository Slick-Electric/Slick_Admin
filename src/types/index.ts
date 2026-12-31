export type AssetStatus = 'Available' | 'Assigned' | 'Under Maintenance' | 'Inactive';

export type MediaType = 'image' | 'video' | 'document';

export interface MediaRecord {
  id: string;
  assetType: 'vehicle' | 'charger' | 'battery' | 'driver';
  assetId: string;
  slot: string;
  mediaType: MediaType;
  originalFilename: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
  url?: string; // Signed/authorized preview URL
}

export interface VehicleGpsInfo {
  gpsBrand: string;
  deviceImei: string;
  simNumber: string;
  installationDate: string;
}

export interface VehicleInsuranceInfo {
  provider: string;
  policyNumber: string;
  insuranceType: string;
  policyStartDate: string;
  policyExpiryDate: string;
  documentPath?: string;
  documentFilename?: string;
  documentUrl?: string;
}

export interface Vehicle {
  id: string;
  slickVehicleId: string;
  registrationNumber: string;
  chassisNumber: string;
  engineNumber: string;
  brand: string;
  model: string;
  variant?: string;
  manufacturingYear: number;
  colour?: string;
  fuelType: string; // Default: Battery
  engineCapacityCc?: number;
  isGpsInstalled: boolean;
  gps?: VehicleGpsInfo;
  hasInsurance: boolean;
  insurance?: VehicleInsuranceInfo;
  purchaseDate: string;
  currentOdometerKm: number;
  lastServiceDate?: string;
  pucCertificateNumber?: string;
  pucExpiryDate?: string;
  additionalNotes?: string;
  status: AssetStatus;
  media: MediaRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface Charger {
  id: string;
  slickChargerId: string;
  brand: string;
  model: string;
  serialNumber: string;
  identificationNumber?: string;
  outputVoltage?: string;
  outputCurrent?: string;
  wattage?: string;
  purchaseDate?: string;
  warrantyExpiryDate?: string;
  additionalNotes?: string;
  status: AssetStatus;
  media: MediaRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface Battery {
  id: string;
  slickBatteryId: string;
  brand: string;
  model: string;
  serialNumber: string;
  identificationNumber?: string;
  bmsMacAddress?: string;
  voltage?: string;
  capacityAh?: string;
  chemistry?: string;
  manufacturingDate?: string;
  purchaseDate?: string;
  warrantyExpiryDate?: string;
  additionalNotes?: string;
  status: AssetStatus;
  media: MediaRecord[];
  createdAt: string;
  updatedAt: string;
}

export type AssignmentStatus = 'Active' | 'Replaced' | 'Removed';

export interface ComponentAssignment {
  id: string;
  componentType: 'battery' | 'charger';
  componentId: string;
  vehicleId: string;
  previousVehicleId?: string;
  assignmentDate: string;
  replacementDate?: string;
  removalDate?: string;
  assignmentStatus: AssignmentStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// DRIVER MANAGEMENT & 7-STEP NEW DRIVER ONBOARDING
// ============================================================================
export type DocumentVerificationStatus =
  | 'Not Uploaded'
  | 'Uploaded'
  | 'Under Verification'
  | 'Verified'
  | 'Rejected';

export type DriverDocType =
  | 'aadhaar_card'
  | 'pan_card'
  | 'address_proof'
  | 'driving_licence'
  | 'profile_selfie'
  | 'delivery_company_id';

export interface DriverDocument {
  id: string;
  driverId: string;
  docType: DriverDocType;
  originalFilename?: string;
  storagePath?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  url?: string;
  verificationStatus: DocumentVerificationStatus;
  rejectionReason?: string;
  uploadedAt?: string;
}

export type DriverApplicationStatus =
  | 'Draft'
  | 'Registration Completed'
  | 'Documents Verification Pending'
  | 'Admin Approval Pending'
  | 'Vehicle Assignment Pending'
  | 'Active'
  | 'Rejected';

export type DepositStatus = 'Pending' | 'Paid' | 'Skipped' | 'Refunded';

export type PlanFrequency = 'daily' | 'weekly' | 'monthly' | 'custom';
export type PenaltyType = 'percentage' | 'fixed';
export type PenaltyFrequency = 'one_time' | 'per_day';
export type SubscriptionPaymentStatus = 'Pending' | 'Paid' | 'Overdue' | 'Waived';

export interface SubscriptionPlan {
  id: string;
  name: string;
  frequency: PlanFrequency;
  customCycleDays?: number;
  baseAmountInr: number;
  gstEnabled: boolean;
  gstPercent: number;
  cycleStartDayOfWeek?: number; // 0=Sun..6=Sat (weekly)
  cycleEndDayOfWeek?: number;   // 0=Sun..6=Sat (weekly)
  cycleStartDayOfMonth?: number; // 1..28 (monthly)
  cycleEndDayOfMonth?: number;   // 0=last day, or 1..31 (monthly)
  dailyStartTime?: string;       // HH:mm (daily)
  dailyEndTime?: string;         // HH:mm (daily)
  gracePeriodHours: number;
  penaltyType: PenaltyType;
  penaltyValue: number;
  penaltyFrequency: PenaltyFrequency;
  description?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DriverSubscription {
  planId: string;
  planName: string;
  frequency: PlanFrequency;
  startDateMode: 'today' | 'custom';
  prorationMode: 'prorated' | 'full_cycle';
  assignedDate: string; // YYYY-MM-DD
  cycleStartDate: string; // YYYY-MM-DD
  cycleEndDate: string; // YYYY-MM-DD
  activeDays: number;
  cycleTotalDays: number;
  isProrated: boolean;
  baseAmountInr: number;
  gstEnabled: boolean;
  gstPercent: number;
  gstAmountInr: number;
  totalAmountInr: number;
  gracePeriodHours: number;
  graceEndsAt: string;
  penaltyType: PenaltyType;
  penaltyValue: number;
  penaltyFrequency: PenaltyFrequency;
  penaltyAmountInr: number;
  finalPayableInr: number;
  paymentStatus: SubscriptionPaymentStatus;
  paymentMethod?: string;
  transactionRef?: string;
  paidAt?: string;
  cycleScheduleLabel?: string;
  deductedDates?: string[];
  deductionNote?: string;
  updatedAt: string;
}

export interface DepositSettings {
  id: string;
  fixedAmountInr: number;
  title: string;
  upiId?: string;
  instructions?: string;
  requireBeforeAssignment: boolean;
  updatedAt: string;
}

export interface TermsSettings {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

export interface Driver {
  id: string;
  slickDriverId: string;
  applicationId: string;

  // Step 1: Personal
  fullName: string;
  mobileNumber: string;
  otpVerified: boolean;
  email?: string;
  emailVerified?: boolean;
  alternateMobile?: string;
  dateOfBirth?: string;
  gender?: 'Male' | 'Female' | 'Other' | 'Prefer not to say' | '';
  profilePhotoPath?: string;
  profilePhotoUrl?: string;
  residentialAddress?: string;
  pinCode?: string;
  state?: string;
  city?: string;
  emergencyContactName?: string;
  emergencyContactNumber?: string;

  // Step 2: Employment
  currentlyWorking?: 'Yes' | 'No' | 'Planning to Join';
  deliveryCompany?: string;
  otherCompanyName?: string;
  employeePartnerId?: string;
  employmentType?: 'Full-time' | 'Part-time' | 'Freelancer' | 'Independent Delivery Partner' | '';
  jobRole?:
    | 'Delivery Executive'
    | 'Pickup & Delivery Executive'
    | 'Warehouse Associate'
    | 'Hub Operations'
    | 'Courier Partner'
    | 'Other'
    | '';
  workingSince?: string;
  totalDeliveryExperience?: string;

  // Step 3: Working Location
  workingPinCode?: string;
  workingState?: string;
  workingCity?: string;
  hubName?: string;
  hubBranchId?: string;
  hubAddress?: string;
  workingAreaLocality?: string;
  preferredDeliveryArea?: string;
  hubContactNumber?: string;

  // Step 4: Delivery Work Info
  deliveryWorkType?:
    | 'Quick Commerce'
    | 'E-commerce Parcel Delivery'
    | 'Food Delivery'
    | 'Grocery Delivery'
    | 'Courier / Logistics'
    | 'Pickup & Drop'
    | 'Warehouse to Customer'
    | 'Other'
    | '';
  avgDailyDistanceKm?: number | '';
  avgWorkingHours?: number | '';
  workingDaysPerWeek?: number | '';
  preferredShift?: 'Morning' | 'Afternoon' | 'Evening' | 'Night' | 'Flexible' | '';

  // Step 5: Driving & Vehicle Info
  drivingExperience?: string;
  hasValidDl: boolean;
  dlNumber?: string;
  dlExpiryDate?: string;
  currentVehicleType?:
    | 'Petrol Bike'
    | 'Electric Bike'
    | 'Electric Scooter'
    | 'Bicycle'
    | 'Company Vehicle'
    | 'No Vehicle'
    | '';

  // Step 6: KYC Docs
  documents: Record<DriverDocType, DriverDocument>;

  // Step 7 & Sync
  acceptedTerms: boolean;
  acceptedPrivacy: boolean;
  applicationStatus: DriverApplicationStatus;
  depositAmountInr?: number;
  depositStatus?: DepositStatus;
  depositPaymentMethod?: string;
  depositTransactionRef?: string;
  depositPaidAt?: string;
  depositNotes?: string;
  razorpayPaymentLinkId?: string;
  razorpayPaymentLinkUrl?: string;
  liveMapUrl?: string;
  assignedVehicleId?: string;
  assignedBatteryId?: string;
  assignedChargerId?: string;
  subscription?: DriverSubscription | null;
  assignedZoneId?: string;
  assignedZone?: ZoneRecord | null;
  assignedZoneIds?: string[];
  assignedZones?: ZoneRecord[];
  lastAppSyncAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type DriverUpdatePayload = Partial<
  Omit<Driver, 'assignedVehicleId' | 'assignedBatteryId' | 'assignedChargerId'>
> & {
  assignedVehicleId?: string | null;
  assignedBatteryId?: string | null;
  assignedChargerId?: string | null;
};

export interface ZonePinArea {
  pinCode: string;
  city: string;
  state: string;
  centerLat: number;
  centerLng: number;
  polygons: number[][][];
}

export interface ZoneRecord {
  id: string;
  code: string;
  name: string;
  city?: string;
  state?: string;
  pincodes: string[];
  areas: ZonePinArea[];
  centerLat: number;
  centerLng: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SyncedDriverPayload {
  found: boolean;
  driverId?: string;
  applicationId?: string;
  fullName?: string;
  mobileNumber?: string;
  profilePhotoUrl?: string;
  applicationStatus?: DriverApplicationStatus;
  deliveryCompany?: string;
  workingCity?: string;
  workingState?: string;
  hubName?: string;
  liveMapUrl?: string;
  assignedVehicle?: {
    id: string;
    slickVehicleId: string;
    registrationNumber: string;
    brand: string;
    model: string;
    status: AssetStatus;
  } | null;
  assignedBattery?: {
    id: string;
    slickBatteryId: string;
    serialNumber: string;
    bmsMacAddress?: string;
    voltage?: string;
    capacityAh?: string;
  } | null;
  assignedCharger?: {
    id: string;
    slickChargerId: string;
    serialNumber: string;
  } | null;
  kycSummary?: {
    verified: number;
    uploaded: number;
    pending: number;
    rejected: number;
    total: number;
  };
  subscription?: DriverSubscription | null;
  assignedZone?: ZoneRecord | null;
  assignedZoneIds?: string[];
  assignedZones?: ZoneRecord[];
  updatedAt?: string;
}

export type DriverRequestKind = 'service' | 'leave' | 'issue';
export type DriverRequestStatus =
  | 'Pending'
  | 'Approved'
  | 'Scheduled'
  | 'In Progress'
  | 'Completed'
  | 'Rejected';

export type LeaveOdoStage =
  | 'before_required'
  | 'before_submitted'
  | 'after_required'
  | 'after_submitted'
  | 'approved_no_bill';

export interface DriverRequestRecord {
  id: string;
  kind: DriverRequestKind;
  driverId?: string;
  slickDriverId?: string;
  driverName: string;
  driverPhone: string;
  driverEmail?: string;
  vehicleRegNo?: string;
  title: string;
  details?: string;
  fromDate?: string;
  toDate?: string;
  issuePhotoUrl?: string;
  issuePhotoPath?: string;
  voiceNoteUrl?: string;
  voiceNotePath?: string;
  voiceDurationSec?: number;
  scheduledDate?: string;
  scheduledTime?: string;
  assignedAgentName?: string;
  assignedAgentPhone?: string;
  odoStage?: LeaveOdoStage;
  beforeOdoPhotoUrl?: string;
  beforeOdoKm?: number;
  beforeOdoSubmittedAt?: string;
  afterOdoPhotoUrl?: string;
  afterOdoKm?: number;
  afterOdoSubmittedAt?: string;
  deductedAmountInr?: number;
  status: DriverRequestStatus;
  adminNote?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}


export interface ZoneOutAlertRecord {
  id: string;
  driverId?: string;
  slickDriverId?: string;
  driverName: string;
  driverPhone: string;
  vehicleRegNo?: string;
  zoneNames: string[];
  pincodes: string[];
  lat: number;
  lng: number;
  message: string;
  status: 'Active' | 'Resolved';
  triggeredAt: string;
  resolvedAt?: string;
}


export interface AppReleaseConfig {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  releaseNotes?: string;
  mandatory?: boolean;
  publishedAt?: string;
}

export interface StaffAccount {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string;
  status: 'Active' | 'Inactive';
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface RazorpayPaymentItem {
  id: string;
  orderId?: string;
  status: string;
  amountInr: number;
  refundedInr: number;
  method?: string;
  contact?: string;
  email?: string;
  description?: string;
  notes: Record<string, string>;
  errorDescription?: string;
  createdAtIso: string;
}

export interface ClientAccount {
  id: string;
  clientCode: string;
  name: string;
  email: string;
  phone: string;
  aadhaarNumber: string;
  aadhaarDocUrl?: string;
  aadhaarDocPath?: string;
  hasDeposit: boolean;
  depositAmountInr: number;
  initialAmountPaidInr: number;
  durationDays: number;
  startDate: string;
  endDate: string;
  vehicleMode?: 'dropdown' | 'manual';
  vehicleId?: string;
  vehicleNumber?: string;
  vehicleModel?: string;
  batteryMode?: 'dropdown' | 'manual';
  batteryId?: string;
  batterySerial?: string;
  batteryLabel?: string;
  batteryVoltage?: string;
  batteryCapacityAh?: string;
  batteryRangeKm?: number;
  batteryMacAddress?: string;
  vehicle360VideoUrl?: string;
  vehicle360VideoPath?: string;
  vehicle360VideoName?: string;
  vehicle360VideoSizeBytes?: number;
  vehicle360VideoUploadedAt?: string;
  status: 'Active' | 'Inactive';
  notes?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export type ClientIssueStatus = 'Open' | 'In Progress' | 'Resolved';

export interface ClientIssueReport {
  id: string;
  clientId: string;
  clientCode: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  vehicleNumber?: string;
  category: string;
  subject: string;
  description: string;
  status: ClientIssueStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

