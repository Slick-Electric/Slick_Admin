import type { Driver, DriverDocType, DriverDocument } from '../types';

export const ALL_KYC_DOC_TYPES: DriverDocType[] = [
  'aadhaar_card',
  'pan_card',
  'address_proof',
  'driving_licence',
  'profile_selfie',
  'delivery_company_id',
];

export const KYC_DOC_LABELS: Record<DriverDocType, string> = {
  aadhaar_card: 'Aadhaar Card',
  pan_card: 'PAN Card',
  address_proof: 'Address Proof',
  driving_licence: 'Driving Licence',
  profile_selfie: 'Profile Selfie',
  delivery_company_id: 'Delivery Company ID Card',
};

export function isDocUploaded(doc?: DriverDocument): boolean {
  return Boolean(doc && (doc.storagePath || doc.url));
}

/**
 * Returns the KYC document keys required for this driver's approval:
 * - Core identity & selfie docs are always required
 * - Driving Licence is required if driver has a valid DL (or uploaded one)
 * - Delivery Company ID is required if currently working (or uploaded one)
 */
export function getRequiredKycDocKeys(
  driver: Pick<Driver, 'hasValidDl' | 'currentlyWorking' | 'documents'>
): DriverDocType[] {
  const required = new Set<DriverDocType>([
    'aadhaar_card',
    'pan_card',
    'address_proof',
    'profile_selfie',
  ]);
  if (driver.hasValidDl || isDocUploaded(driver.documents?.driving_licence)) {
    required.add('driving_licence');
  }
  if (
    driver.currentlyWorking === 'Yes' ||
    isDocUploaded(driver.documents?.delivery_company_id)
  ) {
    required.add('delivery_company_id');
  }
  for (const dt of ALL_KYC_DOC_TYPES) {
    const st = driver.documents?.[dt]?.verificationStatus;
    if (st && st !== 'Not Uploaded') {
      required.add(dt);
    }
  }
  return ALL_KYC_DOC_TYPES.filter((dt) => required.has(dt));
}

export function getKycApprovalProgress(
  driver: Pick<Driver, 'hasValidDl' | 'currentlyWorking' | 'documents'>
): {
  requiredKeys: DriverDocType[];
  verifiedCount: number;
  requiredCount: number;
  uploadedPendingCount: number;
  rejectedCount: number;
  allApproved: boolean;
} {
  const requiredKeys = getRequiredKycDocKeys(driver);
  let verifiedCount = 0;
  let uploadedPendingCount = 0;
  let rejectedCount = 0;

  for (const key of ALL_KYC_DOC_TYPES) {
    const st = driver.documents?.[key]?.verificationStatus || 'Not Uploaded';
    if (st === 'Rejected') rejectedCount += 1;
    if (st === 'Uploaded' || st === 'Under Verification') uploadedPendingCount += 1;
  }

  for (const key of requiredKeys) {
    const st = driver.documents?.[key]?.verificationStatus || 'Not Uploaded';
    if (st === 'Verified') verifiedCount += 1;
  }

  const allApproved =
    requiredKeys.length > 0 &&
    verifiedCount === requiredKeys.length &&
    uploadedPendingCount === 0 &&
    rejectedCount === 0;

  return {
    requiredKeys,
    verifiedCount,
    requiredCount: requiredKeys.length,
    uploadedPendingCount,
    rejectedCount,
    allApproved,
  };
}

export function isDriverKycApproved(
  driver: Pick<Driver, 'hasValidDl' | 'currentlyWorking' | 'documents'>
): boolean {
  return getKycApprovalProgress(driver).allApproved;
}
