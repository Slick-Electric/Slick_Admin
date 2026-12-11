import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileText,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  DepositSettings,
  DocumentVerificationStatus,
  Driver,
  DriverDocType,
  DriverDocument,
  SubscriptionPlan,
} from '../../types';
import { api, uploadMediaFile, validateMediaFile } from '../../services/api';
import { calculateDriverSubscription, formatReadableDate, todayYmd } from '../../utils/billing';
import { lookupIndianPinCode } from '../../utils/pincodeLookup';
import { FieldLabel, Input, Select, StatusBadge, Textarea } from '../ui/Common';
import { PlanPreviewSelector } from './DriverSubscriptionSection';

const DRAFT_STORAGE_KEY = 'slick_driver_onboarding_draft_v1';

const DELIVERY_COMPANIES = [
  'Ekart',
  'Shadowfax',
  'Blinkit',
  'Zepto',
  'Swiggy',
  'Zomato',
  'Amazon',
  'Flipkart',
  'Delhivery',
  'Xpressbees',
  'Porter',
  'BigBasket',
  'Dunzo',
  'Other',
] as const;

const EMPLOYMENT_TYPES = [
  'Full-time',
  'Part-time',
  'Freelancer',
  'Independent Delivery Partner',
] as const;

const JOB_ROLES = [
  'Delivery Executive',
  'Pickup & Delivery Executive',
  'Warehouse Associate',
  'Hub Operations',
  'Courier Partner',
  'Other',
] as const;

const DELIVERY_WORK_TYPES = [
  'Quick Commerce',
  'E-commerce Parcel Delivery',
  'Food Delivery',
  'Grocery Delivery',
  'Courier / Logistics',
  'Pickup & Drop',
  'Warehouse to Customer',
  'Other',
] as const;

const SHIFTS = ['Morning', 'Afternoon', 'Evening', 'Night', 'Flexible'] as const;

const VEHICLE_TYPES = [
  'Petrol Bike',
  'Electric Bike',
  'Electric Scooter',
  'Bicycle',
  'Company Vehicle',
  'No Vehicle',
] as const;

const KYC_DOCS: Array<{ key: DriverDocType; label: string; hint: string }> = [
  { key: 'aadhaar_card', label: 'Aadhaar Card', hint: 'Front & Back or e-Aadhaar PDF' },
  { key: 'pan_card', label: 'PAN Card', hint: 'Clear photo or PDF' },
  { key: 'address_proof', label: 'Address Proof', hint: 'Utility bill / Rent agreement / Voter ID' },
  { key: 'driving_licence', label: 'Driving Licence', hint: 'Front side showing DL number' },
  { key: 'profile_selfie', label: 'Profile Selfie', hint: 'Clear face photo in good lighting' },
  { key: 'delivery_company_id', label: 'Delivery Company ID Card', hint: 'Partner badge or app ID screenshot' },
];

const STEPS = [
  { id: 1, title: 'Personal' },
  { id: 2, title: 'Employment' },
  { id: 3, title: 'Location' },
  { id: 4, title: 'Delivery Work' },
  { id: 5, title: 'Driving' },
  { id: 6, title: 'KYC Docs' },
  { id: 7, title: 'Review' },
];

interface DraftState {
  step: number;
  draftAssetId: string;
  // Step 1
  fullName: string;
  mobileDigits: string;
  otpVerified: boolean;
  email: string;
  emailVerified: boolean;
  alternateMobile: string;
  dateOfBirth: string;
  gender: Driver['gender'];
  profilePhotoPath: string;
  profilePhotoUrl: string;
  residentialAddress: string;
  pinCode: string;
  state: string;
  city: string;
  emergencyContactName: string;
  emergencyContactNumber: string;
  // Step 2
  currentlyWorking: 'Yes' | 'No' | 'Planning to Join';
  deliveryCompany: string;
  otherCompanyName: string;
  employeePartnerId: string;
  employmentType: Driver['employmentType'];
  jobRole: Driver['jobRole'];
  workingSince: string;
  totalDeliveryExperience: string;
  // Step 3
  workingPinCode: string;
  workingState: string;
  workingCity: string;
  hubName: string;
  hubBranchId: string;
  hubAddress: string;
  workingAreaLocality: string;
  preferredDeliveryArea: string;
  hubContactNumber: string;
  // Step 4
  deliveryWorkType: Driver['deliveryWorkType'];
  avgDailyDistanceKm: string;
  avgWorkingHours: string;
  workingDaysPerWeek: string;
  preferredShift: Driver['preferredShift'];
  // Step 5
  drivingExperience: string;
  hasValidDl: boolean;
  dlNumber: string;
  dlExpiryDate: string;
  currentVehicleType: Driver['currentVehicleType'];
  // Step 6
  documents: Record<DriverDocType, DriverDocument>;
  // Step 7
  selectedPlanId: string;
  planStartDateMode: 'today' | 'custom';
  planCustomStartDate: string;
  planProrationMode: 'prorated' | 'full_cycle';
  acceptedTerms: boolean;
  acceptedPrivacy: boolean;
  updatedAt: string;
}

function createInitialDraft(): DraftState {
  const draftAssetId = `drv-draft-${Date.now()}`;
  const makeDoc = (docType: DriverDocType): DriverDocument => ({
    id: `doc-${docType}`,
    driverId: draftAssetId,
    docType,
    verificationStatus: 'Not Uploaded',
  });
  return {
    step: 1,
    draftAssetId,
    fullName: '',
    mobileDigits: '',
    otpVerified: false,
    email: '',
    emailVerified: false,
    alternateMobile: '',
    dateOfBirth: '',
    gender: '',
    profilePhotoPath: '',
    profilePhotoUrl: '',
    residentialAddress: '',
    pinCode: '',
    state: '',
    city: '',
    emergencyContactName: '',
    emergencyContactNumber: '',
    currentlyWorking: 'Yes',
    deliveryCompany: '',
    otherCompanyName: '',
    employeePartnerId: '',
    employmentType: '',
    jobRole: '',
    workingSince: '',
    totalDeliveryExperience: '',
    workingPinCode: '',
    workingState: '',
    workingCity: '',
    hubName: '',
    hubBranchId: '',
    hubAddress: '',
    workingAreaLocality: '',
    preferredDeliveryArea: '',
    hubContactNumber: '',
    deliveryWorkType: '',
    avgDailyDistanceKm: '',
    avgWorkingHours: '',
    workingDaysPerWeek: '',
    preferredShift: '',
    drivingExperience: '',
    hasValidDl: true,
    dlNumber: '',
    dlExpiryDate: '',
    currentVehicleType: '',
    documents: {
      aadhaar_card: makeDoc('aadhaar_card'),
      pan_card: makeDoc('pan_card'),
      address_proof: makeDoc('address_proof'),
      driving_licence: makeDoc('driving_licence'),
      profile_selfie: makeDoc('profile_selfie'),
      delivery_company_id: makeDoc('delivery_company_id'),
    },
    selectedPlanId: '',
    planStartDateMode: 'today',
    planCustomStartDate: todayYmd(),
    planProrationMode: 'prorated',
    acceptedTerms: false,
    acceptedPrivacy: false,
    updatedAt: new Date().toISOString(),
  };
}

interface DriverOnboardingFlowProps {
  existingDrivers?: Driver[];
  depositSettings: DepositSettings;
  subscriptionPlans: SubscriptionPlan[];
  onClose: () => void;
  onSubmitted: (driver: Driver) => Promise<void>;
  onRefresh?: () => Promise<void>;
}

export const DriverOnboardingFlow: React.FC<DriverOnboardingFlowProps> = ({
  existingDrivers = [],
  depositSettings,
  subscriptionPlans,
  onClose,
  onSubmitted,
  onRefresh,
}) => {
  const [draft, setDraft] = useState<DraftState>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as DraftState;
    } catch {
      // Ignore
    }
    return createInitialDraft();
  });

  const [hasSavedDraftPrompt, setHasSavedDraftPrompt] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!saved) return false;
      const parsed = JSON.parse(saved) as DraftState;
      return Boolean(parsed.fullName || parsed.mobileDigits || parsed.step > 1);
    } catch {
      return false;
    }
  });

  // OTP state
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSentHint, setOtpSentHint] = useState<string | null>(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpResendSec, setOtpResendSec] = useState(0);
  const [otpProvider, setOtpProvider] = useState<'2factor' | 'unconfigured'>('unconfigured');
  const [show2FactorConfig, setShow2FactorConfig] = useState(false);
  const [twoFactorKeyInput, setTwoFactorKeyInput] = useState('');
  const [twoFactorTemplateInput, setTwoFactorTemplateInput] = useState('');
  const [savingOtpConfig, setSavingOtpConfig] = useState(false);

  useEffect(() => {
    void api
      .getOtpConfig()
      .then((cfg) => {
        setOtpProvider(cfg.provider);
        if (!cfg.configured) setShow2FactorConfig(true);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (otpResendSec <= 0) return;
    const t = setInterval(() => {
      setOtpResendSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [otpResendSec]);

  // Email OTP state
  const [emailOtpInput, setEmailOtpInput] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpHint, setEmailOtpHint] = useState<string | null>(null);
  const [emailOtpSending, setEmailOtpSending] = useState(false);
  const [emailOtpVerifying, setEmailOtpVerifying] = useState(false);
  const [emailResendSec, setEmailResendSec] = useState(0);
  const [emailProvider, setEmailProvider] = useState<'smtp' | 'resend' | 'unconfigured'>('unconfigured');
  const [emailFromAddress, setEmailFromAddress] = useState('Slick Electric <verification@slickelectric.in>');
  const [showEmailConfig, setShowEmailConfig] = useState(false);
  const [emailConfigMode, setEmailConfigMode] = useState<'smtp' | 'resend'>('smtp');
  const [smtpHostInput, setSmtpHostInput] = useState('smtp.zoho.in');
  const [smtpPortInput, setSmtpPortInput] = useState('465');
  const [smtpUserInput, setSmtpUserInput] = useState('verification@slickelectric.in');
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [resendKeyInput, setResendKeyInput] = useState('');
  const [savingEmailConfig, setSavingEmailConfig] = useState(false);

  useEffect(() => {
    void api
      .getEmailOtpConfig()
      .then((cfg) => {
        setEmailProvider(cfg.provider);
        setEmailFromAddress(cfg.fromAddress || 'Slick Electric <verification@slickelectric.in>');
        if (cfg.smtpHost) setSmtpHostInput(cfg.smtpHost);
        if (cfg.smtpPort) setSmtpPortInput(String(cfg.smtpPort));
        if (cfg.smtpUser) setSmtpUserInput(cfg.smtpUser);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (emailResendSec <= 0) return;
    const t = setInterval(() => {
      setEmailResendSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [emailResendSec]);

  // Company search
  const [companySearch, setCompanySearch] = useState('');

  // Upload & preview
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string; mime?: string } | null>(
    null
  );

  const [stepError, setStepError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedDriver, setSubmittedDriver] = useState<Driver | null>(null);
  const [depositMethod, setDepositMethod] = useState('UPI');
  const [depositRef, setDepositRef] = useState('');
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [razorpayLinkInfo, setRazorpayLinkInfo] = useState<{
    id: string;
    url: string;
    message: string;
  } | null>(null);

  // Auto-save progress automatically
  useEffect(() => {
    if (submittedDriver) return;
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ ...draft, updatedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [draft, submittedDriver]);

  const updateDraft = (patch: Partial<DraftState>) => {
    setStepError(null);
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  // PIN code lookups (Step 1 & Step 3)
  const handleHomePinChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    updateDraft({ pinCode: clean });
    if (clean.length === 6) {
      const res = await lookupIndianPinCode(clean);
      if (res) {
        setDraft((prev) => ({ ...prev, pinCode: clean, state: res.state, city: res.city }));
      }
    }
  };

  const handleWorkingPinChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    updateDraft({ workingPinCode: clean });
    if (clean.length === 6) {
      const res = await lookupIndianPinCode(clean);
      if (res) {
        setDraft((prev) => ({
          ...prev,
          workingPinCode: clean,
          workingState: res.state,
          workingCity: res.city,
        }));
      }
    }
  };

  const handleSaveTwoFactorKey = async () => {
    if (!twoFactorKeyInput.trim()) {
      setStepError('Enter your 2Factor.in API Key.');
      return;
    }
    setSavingOtpConfig(true);
    setStepError(null);
    try {
      await api.saveOtpConfig(twoFactorKeyInput.trim(), twoFactorTemplateInput.trim());
      setOtpProvider('2factor');
      setShow2FactorConfig(false);
      setTwoFactorKeyInput('');
      setOtpSentHint('2Factor.in SMS OTP is now active! Click Send OTP to send SMS to the driver.');
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Failed to save 2Factor API Key');
    } finally {
      setSavingOtpConfig(false);
    }
  };

  const findDuplicateByMobile = (digits: string) => {
    const clean = digits.replace(/\D/g, '').slice(-10);
    if (clean.length !== 10) return null;
    return (
      existingDrivers.find(
        (d) => (d.mobileNumber || '').replace(/\D/g, '').slice(-10) === clean
      ) || null
    );
  };

  const findDuplicateByEmail = (rawEmail: string) => {
    const clean = rawEmail.trim().toLowerCase();
    if (!clean) return null;
    return (
      existingDrivers.find(
        (d) => (d.email || '').trim().toLowerCase() === clean
      ) || null
    );
  };

  const handleSendOtp = async () => {
    if (draft.mobileDigits.length !== 10) {
      setStepError('Enter a valid 10-digit Indian mobile number first.');
      return;
    }
    const dupPhone = findDuplicateByMobile(draft.mobileDigits);
    if (dupPhone) {
      setStepError(
        `Mobile number +91 ${draft.mobileDigits} is already registered to ${dupPhone.fullName} (${dupPhone.slickDriverId}).`
      );
      return;
    }
    setOtpSending(true);
    setStepError(null);
    try {
      const res = await api.sendOtp(draft.mobileDigits);
      setOtpProvider(res.provider);
      setOtpSent(true);
      setOtpResendSec(30);
      setOtpInput('');
      setOtpSentHint(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send OTP';
      setStepError(msg);
      if (msg.toLowerCase().includes('not configured')) {
        setShow2FactorConfig(true);
      }
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (otpInput.trim().length < 4) {
      setStepError('Enter the 4 to 6 digit OTP shared by the driver.');
      return;
    }
    setOtpVerifying(true);
    setStepError(null);
    try {
      const res = await api.verifyOtp(draft.mobileDigits, otpInput.trim());
      if (res.verified) {
        updateDraft({ otpVerified: true });
        setOtpSentHint(null);
        setOtpSent(false);
      }
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleSaveEmailConfig = async () => {
    setSavingEmailConfig(true);
    setStepError(null);
    try {
      const res = await api.saveEmailOtpConfig({
        provider: emailConfigMode,
        fromAddress: emailFromAddress.trim() || 'Slick Electric <verification@slickelectric.in>',
        smtpHost: smtpHostInput.trim(),
        smtpPort: Number(smtpPortInput || 465),
        smtpUser: smtpUserInput.trim(),
        smtpPass: smtpPassInput,
        resendApiKey: resendKeyInput.trim(),
      });
      setEmailProvider(res.provider);
      setEmailFromAddress(res.fromAddress);
      setShowEmailConfig(false);
      setSmtpPassInput('');
      setResendKeyInput('');
      setEmailOtpHint(`Email sender active (${res.fromAddress}). Click Send Email OTP.`);
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Failed to save email sender config');
    } finally {
      setSavingEmailConfig(false);
    }
  };

  const handleSendEmailOtp = async () => {
    const cleanEmail = (draft.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setStepError('Enter a valid driver email address first.');
      return;
    }
    const dupEmail = findDuplicateByEmail(cleanEmail);
    if (dupEmail) {
      setStepError(
        `Email ${cleanEmail} is already registered to ${dupEmail.fullName} (${dupEmail.slickDriverId}).`
      );
      return;
    }
    setEmailOtpSending(true);
    setStepError(null);
    try {
      const res = await api.sendEmailOtp(cleanEmail);
      setEmailOtpSent(true);
      setEmailResendSec(30);
      setEmailOtpInput('');
      setEmailOtpHint(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send Email OTP';
      setStepError(msg);
      if (msg.toLowerCase().includes('not configured')) {
        setShowEmailConfig(true);
      }
    } finally {
      setEmailOtpSending(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    if (emailOtpInput.trim().length < 6) {
      setStepError('Enter the 6-digit Email OTP.');
      return;
    }
    setEmailOtpVerifying(true);
    setStepError(null);
    try {
      const res = await api.verifyEmailOtp((draft.email || '').trim(), emailOtpInput.trim());
      if (res.verified) {
        updateDraft({ emailVerified: true });
        setEmailOtpHint(null);
        setEmailOtpSent(false);
      }
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Email OTP verification failed');
    } finally {
      setEmailOtpVerifying(false);
    }
  };

  const handleProfilePhotoUpload = async (file: File) => {
    const err = validateMediaFile(file, 'image');
    if (err) {
      setStepError(err);
      return;
    }
    setUploadingKey('profile_photo');
    setStepError(null);
    try {
      const rec = await uploadMediaFile(file, 'driver', draft.draftAssetId, 'profile_photo');
      updateDraft({
        profilePhotoPath: rec.storagePath,
        profilePhotoUrl: rec.url || URL.createObjectURL(file),
      });
    } catch (e) {
      setStepError(e instanceof Error ? e.message : 'Profile photo upload failed');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleKycDocUpload = async (docType: DriverDocType, file: File) => {
    const err = validateMediaFile(file, 'document');
    if (err) {
      setStepError(err);
      return;
    }
    setUploadingKey(docType);
    setStepError(null);
    try {
      const rec = await uploadMediaFile(file, 'driver', draft.draftAssetId, docType);
      setDraft((prev) => ({
        ...prev,
        documents: {
          ...prev.documents,
          [docType]: {
            id: rec.id,
            driverId: prev.draftAssetId,
            docType,
            originalFilename: rec.originalFilename,
            storagePath: rec.storagePath,
            mimeType: rec.mimeType,
            fileSizeBytes: rec.fileSizeBytes,
            url: rec.url,
            verificationStatus: 'Uploaded' as DocumentVerificationStatus,
            uploadedAt: rec.uploadedAt,
          },
        },
      }));
    } catch (e) {
      setStepError(e instanceof Error ? e.message : 'Document upload failed');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleRemoveKycDoc = (docType: DriverDocType) => {
    setDraft((prev) => ({
      ...prev,
      documents: {
        ...prev.documents,
        [docType]: {
          id: `doc-${docType}`,
          driverId: prev.draftAssetId,
          docType,
          verificationStatus: 'Not Uploaded',
        },
      },
    }));
  };

  const validateStep = (s: number): boolean => {
    setStepError(null);
    if (s === 1) {
      if (!draft.fullName.trim()) {
        setStepError('Full Name is required.');
        return false;
      }
      if (draft.mobileDigits.length !== 10) {
        setStepError('Valid 10-digit Mobile Number (+91) is required.');
        return false;
      }
      const dupPhone = findDuplicateByMobile(draft.mobileDigits);
      if (dupPhone) {
        setStepError(
          `Mobile number +91 ${draft.mobileDigits} is already registered to ${dupPhone.fullName} (${dupPhone.slickDriverId}).`
        );
        return false;
      }
      if (!draft.otpVerified) {
        setStepError('Please complete OTP Verification for the mobile number.');
        return false;
      }
      if (!(draft.email || '').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((draft.email || '').trim())) {
        setStepError('Valid Email Address is required.');
        return false;
      }
      const dupEmail = findDuplicateByEmail(draft.email || '');
      if (dupEmail) {
        setStepError(
          `Email ${(draft.email || '').trim().toLowerCase()} is already registered to ${dupEmail.fullName} (${dupEmail.slickDriverId}).`
        );
        return false;
      }
      if (!draft.emailVerified) {
        setStepError('Please complete Email OTP Verification.');
        return false;
      }
    }
    if (s === 2 && draft.currentlyWorking === 'Yes') {
      if (!draft.deliveryCompany) {
        setStepError('Select your delivery company or choose "No" / "Planning to Join".');
        return false;
      }
      if (draft.deliveryCompany === 'Other' && !draft.otherCompanyName.trim()) {
        setStepError('Enter your delivery company name.');
        return false;
      }
    }
    if (s === 4 && !draft.deliveryWorkType) {
      setStepError('Select the type of delivery work you perform.');
      return false;
    }
    if (s === 5 && draft.hasValidDl && !draft.dlNumber.trim()) {
      setStepError('Enter your Driving Licence Number or select No for valid Driving Licence.');
      return false;
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(draft.step)) return;
    updateDraft({ step: Math.min(7, draft.step + 1) });
  };

  const goPrev = () => {
    setStepError(null);
    updateDraft({ step: Math.max(1, draft.step - 1) });
  };

  const activePlans = subscriptionPlans.filter((p) => p.isActive !== false);

  const handleFinalSubmit = async () => {
    setStepError(null);
    if (activePlans.length > 0 && !draft.selectedPlanId) {
      setStepError('Please select a subscription plan before submitting.');
      return;
    }
    if (!draft.acceptedTerms || !draft.acceptedPrivacy) {
      setStepError('Please accept both Terms & Conditions and Privacy Policy before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const chosenPlan = activePlans.find((p) => p.id === draft.selectedPlanId) || null;
      const builtSubscription = chosenPlan
        ? calculateDriverSubscription({
            plan: chosenPlan,
            startDateMode: draft.planStartDateMode || 'today',
            startDate:
              (draft.planStartDateMode || 'today') === 'custom'
                ? draft.planCustomStartDate || todayYmd()
                : todayYmd(),
            prorationMode: draft.planProrationMode || 'prorated',
          })
        : null;

      const payload: Partial<Driver> = {
        fullName: draft.fullName.trim(),
        mobileNumber: `+91 ${draft.mobileDigits}`,
        otpVerified: draft.otpVerified,
        email: (draft.email || '').trim().toLowerCase(),
        emailVerified: draft.emailVerified,
        alternateMobile: draft.alternateMobile,
        dateOfBirth: draft.dateOfBirth,
        gender: draft.gender,
        profilePhotoPath: draft.profilePhotoPath,
        profilePhotoUrl: draft.profilePhotoUrl,
        residentialAddress: draft.residentialAddress,
        pinCode: draft.pinCode,
        state: draft.state,
        city: draft.city,
        emergencyContactName: draft.emergencyContactName,
        emergencyContactNumber: draft.emergencyContactNumber,
        currentlyWorking: draft.currentlyWorking,
        deliveryCompany: draft.currentlyWorking === 'Yes' ? draft.deliveryCompany : '',
        otherCompanyName: draft.otherCompanyName,
        employeePartnerId: draft.employeePartnerId,
        employmentType: draft.employmentType,
        jobRole: draft.jobRole,
        workingSince: draft.workingSince,
        totalDeliveryExperience: draft.totalDeliveryExperience,
        workingPinCode: draft.workingPinCode,
        workingState: draft.workingState,
        workingCity: draft.workingCity,
        hubName: draft.hubName,
        hubBranchId: draft.hubBranchId,
        hubAddress: draft.hubAddress,
        workingAreaLocality: draft.workingAreaLocality,
        preferredDeliveryArea: draft.preferredDeliveryArea,
        hubContactNumber: draft.hubContactNumber,
        deliveryWorkType: draft.deliveryWorkType,
        avgDailyDistanceKm: draft.avgDailyDistanceKm ? Number(draft.avgDailyDistanceKm) : '',
        avgWorkingHours: draft.avgWorkingHours ? Number(draft.avgWorkingHours) : '',
        workingDaysPerWeek: draft.workingDaysPerWeek ? Number(draft.workingDaysPerWeek) : '',
        preferredShift: draft.preferredShift,
        drivingExperience: draft.drivingExperience,
        hasValidDl: draft.hasValidDl,
        dlNumber: draft.dlNumber,
        dlExpiryDate: draft.dlExpiryDate,
        currentVehicleType: draft.currentVehicleType,
        documents: draft.documents,
        acceptedTerms: draft.acceptedTerms,
        acceptedPrivacy: draft.acceptedPrivacy,
        applicationStatus: 'Registration Completed',
        depositAmountInr: depositSettings.fixedAmountInr,
        depositStatus: 'Pending',
        subscription: builtSubscription,
      };

      const created = await api.createDriver(payload);
      if (builtSubscription) {
        await api
          .assignDriverSubscription(created.id, {
            subscription: builtSubscription,
            mobileNumber: created.mobileNumber,
          })
          .catch(() => undefined);
      }
      const createdWithSub = builtSubscription
        ? { ...created, subscription: builtSubscription }
        : created;
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      setSubmittedDriver(createdWithSub);
      await onSubmitted(createdWithSub);
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  // ========================================================================
  // CONFIRMATION SCREEN + FIXED DEPOSIT PAYMENT / SKIP STEP
  // ========================================================================
  if (submittedDriver) {
    const depAmount = Number(
      submittedDriver.depositAmountInr ?? depositSettings.fixedAmountInr ?? 5000
    );
    const depStatus = submittedDriver.depositStatus || 'Pending';

    const handleDriverDepositAction = async (action: 'pay' | 'skip') => {
      setDepositBusy(true);
      setDepositError(null);
      try {
        const updated = await api.updateDriverDeposit(submittedDriver.id, {
          action,
          amountInr: depAmount,
          paymentMethod: action === 'pay' ? depositMethod : undefined,
          transactionRef: action === 'pay' ? depositRef : undefined,
        });
        setSubmittedDriver(updated);
        if (onRefresh) await onRefresh();
      } catch (err) {
        setDepositError(err instanceof Error ? err.message : 'Failed to update deposit');
      } finally {
        setDepositBusy(false);
      }
    };

    const pipeline = [
      { label: 'Registration Completed', done: true },
      {
        label:
          depStatus === 'Paid'
            ? `Security Deposit Paid (₹${depAmount.toLocaleString('en-IN')})`
            : depStatus === 'Skipped'
            ? 'Security Deposit Skipped (Payable Later)'
            : `Security Deposit Pending (₹${depAmount.toLocaleString('en-IN')})`,
        done: depStatus === 'Paid',
        current: depStatus === 'Pending',
      },
      { label: 'Documents Verification Pending', done: false, current: depStatus !== 'Pending' },
      { label: 'Admin Approval Pending', done: false },
      { label: 'Vehicle Assignment Pending', done: false },
    ];
    return (
      <div className="w-full max-w-4xl mx-auto py-4">
        <div className="rounded-3xl border border-[#BEF264] bg-white shadow-2xs p-6 sm:p-8 text-center shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-[#C8F23A] text-slate-950 flex items-center justify-center mx-auto mb-5">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <span className="inline-block px-3 py-1 rounded-full bg-[#ECFCCB] text-[#3F6212] text-xs font-mono font-bold">
            Application ID: {submittedDriver.applicationId}
          </span>
          <h2 className="text-2xl font-extrabold text-slate-950 mt-4">
            Your Application Has Been Submitted!
          </h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Your Slick Electric driver registration is now under review. Complete the fixed security deposit below to proceed with vehicle assignment, or skip for now.
          </p>

          {/* Fixed Deposit Payment / Skip Prompt */}
          <div className="mt-6 rounded-2xl border border-[#BEF264] bg-[#F7FEE7] p-5 text-left space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#3F6212]">
                  {depositSettings.title || 'Slick Electric Security Deposit'}
                </p>
                <p className="text-2xl font-extrabold text-slate-950 mt-0.5">
                  ₹{depAmount.toLocaleString('en-IN')}
                </p>
              </div>
              <StatusBadge status={depStatus} />
            </div>

            {depositSettings.instructions && (
              <p className="text-xs text-slate-600">{depositSettings.instructions}</p>
            )}
            {depositSettings.upiId && depStatus === 'Pending' && (
              <p className="text-xs text-slate-700">
                UPI ID: <strong className="font-mono text-slate-950">{depositSettings.upiId}</strong>
              </p>
            )}

            {depositError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {depositError}
              </p>
            )}

            {depStatus === 'Pending' ? (
              <div className="space-y-3 pt-1">
                {/* Razorpay Payment Link + Branded Email */}
                <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Send Razorpay payment link to{' '}
                      <span className="font-mono text-slate-950">
                        {submittedDriver.email || 'driver email'}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={depositBusy || !submittedDriver.email}
                      onClick={async () => {
                        setDepositBusy(true);
                        setDepositError(null);
                        try {
                          const res = await api.sendDepositPaymentLink({
                            driverId: submittedDriver.id,
                            driverName: submittedDriver.fullName,
                            driverEmail: submittedDriver.email || '',
                            driverPhone: submittedDriver.mobileNumber,
                            amountInr: depAmount,
                          });
                          setRazorpayLinkInfo({
                            id: res.paymentLinkId,
                            url: res.shortUrl,
                            message: res.message,
                          });
                        } catch (err) {
                          setDepositError(
                            err instanceof Error ? err.message : 'Failed to send Razorpay email'
                          );
                        } finally {
                          setDepositBusy(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-lg bg-slate-950 text-[#C8F23A] text-xs font-bold hover:bg-slate-800 disabled:opacity-45 shrink-0"
                    >
                      {depositBusy ? 'Sending...' : `Activate & Email Pay Link (₹${depAmount.toLocaleString('en-IN')})`}
                    </button>
                  </div>

                  {razorpayLinkInfo && (
                    <div className="rounded-lg bg-[#F7FEE7] border border-[#BEF264] p-2.5 space-y-2 text-xs">
                      <p className="font-semibold text-[#3F6212]">{razorpayLinkInfo.message}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={razorpayLinkInfo.url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 font-bold"
                        >
                          Open Razorpay Pay Link →
                        </a>
                        <button
                          type="button"
                          disabled={depositBusy}
                          onClick={async () => {
                            setDepositBusy(true);
                            setDepositError(null);
                            try {
                              const st = await api.syncRazorpayStatus({
                                driverId: submittedDriver.id,
                                paymentLinkId: razorpayLinkInfo.id,
                              });
                              if (st.paid) {
                                setSubmittedDriver({
                                  ...submittedDriver,
                                  depositStatus: 'Paid',
                                  depositPaymentMethod: 'Razorpay',
                                  depositTransactionRef: st.paymentId || razorpayLinkInfo.id,
                                });
                                if (onRefresh) await onRefresh();
                              } else {
                                setDepositError(`Razorpay status: ${st.status} (complete payment first)`);
                              }
                            } catch (err) {
                              setDepositError(
                                err instanceof Error ? err.message : 'Status check failed'
                              );
                            } finally {
                              setDepositBusy(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-semibold"
                        >
                          Check Payment Status
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Select
                    value={depositMethod}
                    onChange={(e) => setDepositMethod(e.target.value)}
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash at Hub</option>
                    <option value="Bank Transfer">Bank Transfer / IMPS</option>
                    <option value="Online Link">Online Payment Link</option>
                  </Select>
                  <Input
                    value={depositRef}
                    onChange={(e) => setDepositRef(e.target.value)}
                    placeholder="UTR / Receipt Ref (optional)"
                  />
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={depositBusy}
                    onClick={() => void handleDriverDepositAction('pay')}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
                  >
                    {depositBusy
                      ? 'Processing...'
                      : `Mark Paid ₹${depAmount.toLocaleString('en-IN')} & Proceed`}
                  </button>
                  <button
                    type="button"
                    disabled={depositBusy}
                    onClick={() => void handleDriverDepositAction('skip')}
                    className="py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-50"
                  >
                    Skip for Now
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
                {depStatus === 'Paid'
                  ? `Deposit recorded via ${submittedDriver.depositPaymentMethod || 'UPI'}${
                      submittedDriver.depositTransactionRef
                        ? ` (Ref: ${submittedDriver.depositTransactionRef})`
                        : ''
                    }. Ready for vehicle assignment!`
                  : 'Deposit skipped for now. You can pay at the hub before or during vehicle handover.'}
              </div>
            )}
          </div>

          {submittedDriver.subscription && (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-left space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#3F6212]">
                    Selected Subscription Plan
                  </p>
                  <p className="text-sm font-extrabold text-slate-950 mt-0.5">
                    {submittedDriver.subscription.planName}
                  </p>
                </div>
                <StatusBadge status={submittedDriver.subscription.paymentStatus} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1">
                <div>
                  <span className="text-slate-400 block text-[11px]">Cycle</span>
                  <span className="font-semibold text-slate-900">
                    {formatReadableDate(submittedDriver.subscription.cycleStartDate)} →{' '}
                    {formatReadableDate(submittedDriver.subscription.cycleEndDate)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Cycle Payable</span>
                  <span className="font-bold text-slate-950">
                    ₹{Number(submittedDriver.subscription.finalPayableInr || 0).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Application Status Tracker
            </p>
            {pipeline.map((item, idx) => (
              <div key={item.label} className="flex items-center gap-3">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    item.done
                      ? 'bg-[#C8F23A] text-slate-950'
                      : item.current
                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                      : 'bg-slate-200 text-slate-400'
                  }`}
                >
                  {item.done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                </div>
                <span
                  className={`text-xs font-semibold ${
                    item.done
                      ? 'text-[#3F6212]'
                      : item.current
                      ? 'text-amber-700'
                      : 'text-slate-400'
                  }`}
                >
                  {item.label}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-xl bg-[#F7FEE7] border border-[#D9F99D] p-3.5 flex items-center gap-3 text-left">
            <Smartphone className="w-5 h-5 text-[#3F6212] shrink-0" />
            <p className="text-xs text-slate-700">
              Synced with <strong className="text-slate-950">JBD Smart BMS (Slick Electric)</strong>{' '}
              app for mobile <span className="font-mono text-[#3F6212]">{submittedDriver.mobileNumber}</span>.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="mt-6 w-full py-3 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-sm font-bold transition-colors"
          >
            Back to Driver Management
          </button>
        </div>
      </div>
    );
  }

  const filteredCompanies = DELIVERY_COMPANIES.filter((c) =>
    c.toLowerCase().includes(companySearch.trim().toLowerCase())
  );

  return (
    <div className="w-full space-y-4">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-950"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#3F6212]">
              Slick Electric Driver Onboarding
            </span>
            <h2 className="text-xl font-bold text-slate-950">
              New Driver Registration
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          {hasSavedDraftPrompt && (
            <div className="inline-flex items-center gap-2.5 rounded-full border border-[#BEF264] bg-[#F7FEE7] px-3.5 py-1.5 text-xs text-slate-700">
              <Clock className="w-3.5 h-3.5 text-[#3F6212] shrink-0" />
              <span>Draft resumed</span>
              <button
                type="button"
                onClick={() => {
                  const fresh = createInitialDraft();
                  localStorage.removeItem(DRAFT_STORAGE_KEY);
                  setDraft(fresh);
                  setHasSavedDraftPrompt(false);
                }}
                className="font-bold text-[#3F6212] hover:underline"
              >
                Start Fresh
              </button>
            </div>
          )}
          <span className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 px-3.5 py-1.5 rounded-full whitespace-nowrap">
            Step {draft.step} of 7
          </span>
        </div>
      </div>

      {/* Step Progress Indicator */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-3.5">
        <div className="grid grid-cols-7 gap-2">
          {STEPS.map((st) => {
            const active = draft.step === st.id;
            const completed = draft.step > st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  if (st.id <= draft.step) updateDraft({ step: st.id });
                }}
                className="flex flex-col items-center gap-1.5 group"
              >
                <div
                  className={`w-full h-1.5 rounded-full transition-colors ${
                    completed
                      ? 'bg-[#C8F23A]'
                      : active
                      ? 'bg-[#C8F23A]'
                      : 'bg-slate-200'
                  }`}
                />
                <span
                  className={`text-[11px] font-semibold truncate max-w-full ${
                    active ? 'text-[#3F6212]' : completed ? 'text-slate-950' : 'text-slate-400'
                  }`}
                >
                  {st.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {stepError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs sm:text-sm text-red-700">
          {stepError}
        </div>
      )}

      {/* ====================================================================
          STEP 1: PERSONAL INFORMATION
      ==================================================================== */}
      {draft.step === 1 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-950">Step 1 – Personal Information</h3>
            <span className="text-[11px] font-medium text-slate-500">
              Verify mobile &amp; email first, then fill personal details
            </span>
          </div>

          {/* Mobile & Email Verification Side-by-Side on Desktop */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Mobile + 2Factor OTP Verification */}
            <div className="rounded-2xl border border-[#BEF264] bg-[#F7FEE7] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#3F6212]">
                    Mobile Verification (+91)
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Send SMS OTP and enter code shared by driver.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShow2FactorConfig((v) => !v)}
                  className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-bold border border-[#84CC16] bg-white text-[#3F6212] hover:bg-[#ECFCCB]"
                >
                  {otpProvider === '2factor' ? '2Factor Active ✓' : 'Configure 2Factor'}
                </button>
              </div>

              {show2FactorConfig && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-900">
                    2Factor.in SMS OTP Configuration
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Input
                      type="password"
                      value={twoFactorKeyInput}
                      onChange={(e) => setTwoFactorKeyInput(e.target.value)}
                      placeholder="Paste your 2Factor.in API Key"
                    />
                    <Input
                      value={twoFactorTemplateInput}
                      onChange={(e) => setTwoFactorTemplateInput(e.target.value)}
                      placeholder="Optional DLT Template Name"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShow2FactorConfig(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingOtpConfig}
                      onClick={handleSaveTwoFactorKey}
                      className="px-3.5 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-50"
                    >
                      {savingOtpConfig ? 'Saving...' : 'Save 2Factor Key'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <div className="px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#3F6212] shrink-0 flex items-center">
                  +91
                </div>
                <Input
                  value={draft.mobileDigits}
                  onChange={(e) => {
                    updateDraft({
                      mobileDigits: e.target.value.replace(/\D/g, '').slice(0, 10),
                      otpVerified: false,
                    });
                    setOtpSent(false);
                  }}
                  placeholder="10-digit mobile number"
                  inputMode="numeric"
                />
                <button
                  type="button"
                  disabled={otpSending || draft.otpVerified || otpResendSec > 0}
                  onClick={handleSendOtp}
                  className="shrink-0 whitespace-nowrap px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-45"
                >
                  {draft.otpVerified
                    ? 'Verified ✓'
                    : otpSending
                    ? 'Sending...'
                    : otpResendSec > 0
                    ? `Resend (${otpResendSec}s)`
                    : otpSent
                    ? 'Resend OTP'
                    : 'Send OTP'}
                </button>
              </div>

              {!draft.otpVerified && (
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <Input
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter SMS OTP (4-6 digits)"
                      inputMode="numeric"
                    />
                    <button
                      type="button"
                      disabled={otpVerifying}
                      onClick={handleVerifyOtp}
                      className="shrink-0 whitespace-nowrap px-4 py-2.5 rounded-xl bg-slate-950 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                    >
                      {otpVerifying ? 'Verifying...' : 'Verify OTP'}
                    </button>
                  </div>
                  {otpSentHint && (
                    <p className="text-[11px] text-[#3F6212] font-medium">{otpSentHint}</p>
                  )}
                </div>
              )}
            </div>

            {/* Email Verification */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    Email Verification
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[280px]">
                    OTP sent from <span className="font-mono text-slate-700">{emailFromAddress}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEmailConfig((v) => !v)}
                  className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-bold border border-slate-300 bg-white text-slate-800 hover:border-slate-900"
                >
                  {emailProvider !== 'unconfigured'
                    ? `${emailProvider.toUpperCase()} Active ✓`
                    : 'Configure Email'}
                </button>
              </div>

              {showEmailConfig && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900">
                      Custom Domain Email Configuration
                    </p>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setEmailConfigMode('smtp')}
                        className={`px-2.5 py-1 rounded-md ${
                          emailConfigMode === 'smtp' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-500'
                        }`}
                      >
                        SMTP
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmailConfigMode('resend')}
                        className={`px-2.5 py-1 rounded-md ${
                          emailConfigMode === 'resend' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-500'
                        }`}
                      >
                        Resend API
                      </button>
                    </div>
                  </div>

                  <div>
                    <FieldLabel label="From Address" />
                    <Input
                      value={emailFromAddress}
                      onChange={(e) => setEmailFromAddress(e.target.value)}
                      placeholder="Slick Electric <verification@slickelectric.in>"
                    />
                  </div>

                  {emailConfigMode === 'smtp' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Input
                        value={smtpHostInput}
                        onChange={(e) => setSmtpHostInput(e.target.value)}
                        placeholder="SMTP Host"
                      />
                      <Input
                        value={smtpPortInput}
                        onChange={(e) => setSmtpPortInput(e.target.value)}
                        placeholder="Port (465 or 587)"
                      />
                      <Input
                        value={smtpUserInput}
                        onChange={(e) => setSmtpUserInput(e.target.value)}
                        placeholder="SMTP Username"
                      />
                      <Input
                        type="password"
                        value={smtpPassInput}
                        onChange={(e) => setSmtpPassInput(e.target.value)}
                        placeholder="SMTP App Password"
                      />
                    </div>
                  ) : (
                    <Input
                      type="password"
                      value={resendKeyInput}
                      onChange={(e) => setResendKeyInput(e.target.value)}
                      placeholder="Paste Resend API Key (re_...)"
                    />
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowEmailConfig(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingEmailConfig}
                      onClick={handleSaveEmailConfig}
                      className="px-3.5 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-50"
                    >
                      {savingEmailConfig ? 'Saving...' : 'Save Email Config'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <Input
                  type="email"
                  value={draft.email || ''}
                  onChange={(e) => {
                    updateDraft({ email: e.target.value, emailVerified: false });
                    setEmailOtpSent(false);
                  }}
                  placeholder="driver@email.com"
                />
                <button
                  type="button"
                  disabled={emailOtpSending || draft.emailVerified || emailResendSec > 0}
                  onClick={handleSendEmailOtp}
                  className="shrink-0 whitespace-nowrap px-4 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-45"
                >
                  {draft.emailVerified
                    ? 'Verified ✓'
                    : emailOtpSending
                    ? 'Sending...'
                    : emailResendSec > 0
                    ? `Resend (${emailResendSec}s)`
                    : emailOtpSent
                    ? 'Resend OTP'
                    : 'Send Email OTP'}
                </button>
              </div>

              {!draft.emailVerified && (
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <Input
                      value={emailOtpInput}
                      onChange={(e) => setEmailOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit Email OTP"
                      inputMode="numeric"
                    />
                    <button
                      type="button"
                      disabled={emailOtpVerifying}
                      onClick={handleVerifyEmailOtp}
                      className="shrink-0 whitespace-nowrap px-4 py-2.5 rounded-xl bg-slate-950 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
                    >
                      {emailOtpVerifying ? 'Verifying...' : 'Verify Email OTP'}
                    </button>
                  </div>
                  {emailOtpHint && (
                    <p className="text-[11px] text-[#3F6212] font-medium">{emailOtpHint}</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Profile Photo + Personal & Address Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start pt-1">
            {/* Compact Profile Photo Card */}
            <div className="lg:col-span-1 rounded-2xl bg-slate-50 border border-slate-200 p-4 flex lg:flex-col items-center gap-4 text-left lg:text-center">
              <div className="w-20 h-20 rounded-2xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                {draft.profilePhotoUrl ? (
                  <img
                    src={draft.profilePhotoUrl}
                    alt="Profile"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <UploadCloud className="w-7 h-7 text-slate-400" />
                )}
              </div>
              <div className="flex-1 lg:flex-none">
                <p className="text-xs font-bold text-slate-950">Profile Photo</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Clear face photo (JPG/PNG)</p>
                <label className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ECFCCB] text-[#3F6212] text-xs font-bold cursor-pointer hover:bg-[#D9F99D]">
                  {uploadingKey === 'profile_photo' ? 'Uploading...' : 'Upload Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleProfilePhotoUpload(f);
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Personal Details 3-Column Grid */}
            <div className="lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2 lg:col-span-2">
                <FieldLabel label="Full Name" required />
                <Input
                  value={draft.fullName}
                  onChange={(e) => updateDraft({ fullName: e.target.value })}
                  placeholder="As per Aadhaar / Driving Licence"
                />
              </div>
              <div>
                <FieldLabel label="Alternate Mobile" />
                <Input
                  value={draft.alternateMobile}
                  onChange={(e) => updateDraft({ alternateMobile: e.target.value })}
                  placeholder="+91 98XXXXXXXX"
                />
              </div>
              <div>
                <FieldLabel label="Date of Birth" />
                <Input
                  type="date"
                  value={draft.dateOfBirth}
                  onChange={(e) => updateDraft({ dateOfBirth: e.target.value })}
                />
              </div>
              <div>
                <FieldLabel label="Gender" />
                <Select
                  value={draft.gender || ''}
                  onChange={(e) => updateDraft({ gender: e.target.value as Driver['gender'] })}
                >
                  <option value="">Select gender...</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </Select>
              </div>
              <div>
                <FieldLabel label="PIN Code" hint="Auto-fills" />
                <Input
                  value={draft.pinCode}
                  onChange={(e) => void handleHomePinChange(e.target.value)}
                  placeholder="6-digit PIN"
                  inputMode="numeric"
                />
              </div>
              <div>
                <FieldLabel label="State" />
                <Input
                  value={draft.state}
                  onChange={(e) => updateDraft({ state: e.target.value })}
                  placeholder="Auto-filled from PIN"
                />
              </div>
              <div>
                <FieldLabel label="City" />
                <Input
                  value={draft.city}
                  onChange={(e) => updateDraft({ city: e.target.value })}
                  placeholder="Auto-filled from PIN"
                />
              </div>
              <div>
                <FieldLabel label="Emergency Contact Name" />
                <Input
                  value={draft.emergencyContactName}
                  onChange={(e) => updateDraft({ emergencyContactName: e.target.value })}
                  placeholder="Parent / Spouse / Friend"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <FieldLabel label="Residential Address" />
                <Input
                  value={draft.residentialAddress}
                  onChange={(e) => updateDraft({ residentialAddress: e.target.value })}
                  placeholder="House no., street, landmark..."
                />
              </div>
              <div>
                <FieldLabel label="Emergency Contact Number" />
                <Input
                  value={draft.emergencyContactNumber}
                  onChange={(e) => updateDraft({ emergencyContactNumber: e.target.value })}
                  placeholder="+91 98XXXXXXXX"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          STEP 2: EMPLOYMENT INFORMATION
      ==================================================================== */}
      {draft.step === 2 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-5">
          <h3 className="text-base font-bold text-slate-950">Step 2 – Employment Information</h3>

          <div>
            <FieldLabel label="Are you currently working with any delivery company?" />
            <div className="grid grid-cols-3 gap-2">
              {(['Yes', 'No', 'Planning to Join'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => updateDraft({ currentlyWorking: opt })}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors ${
                    draft.currentlyWorking === opt
                      ? 'bg-[#C8F23A] text-slate-950 border-[#C8F23A]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-zinc-500'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {draft.currentlyWorking === 'Yes' ? (
            <div className="space-y-4 pt-2 border-t border-slate-200">
              <div>
                <FieldLabel
                  label="Select your delivery company"
                  hint="Select one company"
                  required
                />
                <div className="relative mb-2.5">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    value={companySearch}
                    onChange={(e) => setCompanySearch(e.target.value)}
                    placeholder="Search Ekart, Zepto, Blinkit, Swiggy..."
                    className="pl-10"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {filteredCompanies.map((company) => {
                    const selected = draft.deliveryCompany === company;
                    return (
                      <button
                        key={company}
                        type="button"
                        onClick={() => updateDraft({ deliveryCompany: company })}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                          selected
                            ? 'bg-[#C8F23A] text-slate-950 border-[#C8F23A]'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-[#84CC16]'
                        }`}
                      >
                        {company}
                      </button>
                    );
                  })}
                </div>
              </div>

              {draft.deliveryCompany === 'Other' && (
                <div>
                  <FieldLabel label="Company Name" required />
                  <Input
                    value={draft.otherCompanyName}
                    onChange={(e) => updateDraft({ otherCompanyName: e.target.value })}
                    placeholder="Enter your delivery company name"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FieldLabel label="Employee / Delivery Partner ID" />
                  <Input
                    value={draft.employeePartnerId}
                    onChange={(e) => updateDraft({ employeePartnerId: e.target.value })}
                    placeholder="Partner ID"
                  />
                </div>
                <div>
                  <FieldLabel label="Employment Type" />
                  <Select
                    value={draft.employmentType || ''}
                    onChange={(e) =>
                      updateDraft({ employmentType: e.target.value as Driver['employmentType'] })
                    }
                  >
                    <option value="">Select type...</option>
                    {EMPLOYMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <FieldLabel label="Job Role" />
                  <Select
                    value={draft.jobRole || ''}
                    onChange={(e) => updateDraft({ jobRole: e.target.value as Driver['jobRole'] })}
                  >
                    <option value="">Select role...</option>
                    {JOB_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <FieldLabel label="Working Since" />
                  <Input
                    type="month"
                    value={draft.workingSince}
                    onChange={(e) => updateDraft({ workingSince: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <FieldLabel label="Total Delivery Experience" />
                  <Input
                    value={draft.totalDeliveryExperience}
                    onChange={(e) => updateDraft({ totalDeliveryExperience: e.target.value })}
                    placeholder="e.g. 1.5 Years"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-500">
              No mandatory company details required when selecting{' '}
              <strong className="text-slate-950">{draft.currentlyWorking}</strong>. You can continue to
              the next step.
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          STEP 3: WORKING LOCATION DETAILS
      ==================================================================== */}
      {draft.step === 3 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-950 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#3F6212]" />
              Step 3 – Working Location Details
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Where are you currently working?</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel label="Working PIN Code" hint="Auto-fills State & City" />
              <Input
                value={draft.workingPinCode}
                onChange={(e) => void handleWorkingPinChange(e.target.value)}
                placeholder="6-digit hub PIN code"
                inputMode="numeric"
              />
            </div>
            <div>
              <FieldLabel label="Working State" />
              <Input
                value={draft.workingState}
                onChange={(e) => updateDraft({ workingState: e.target.value })}
                placeholder="State"
              />
            </div>
            <div>
              <FieldLabel label="Working City" />
              <Input
                value={draft.workingCity}
                onChange={(e) => updateDraft({ workingCity: e.target.value })}
                placeholder="City"
              />
            </div>
            <div>
              <FieldLabel label="Company / Delivery Hub Name" />
              <Input
                value={draft.hubName}
                onChange={(e) => updateDraft({ hubName: e.target.value })}
                placeholder="e.g. Koramangala Dark Store #4"
              />
            </div>
            <div>
              <FieldLabel label="Hub / Branch ID" />
              <Input
                value={draft.hubBranchId}
                onChange={(e) => updateDraft({ hubBranchId: e.target.value })}
                placeholder="e.g. KRM-04"
              />
            </div>
            <div>
              <FieldLabel label="Hub Contact Number" />
              <Input
                value={draft.hubContactNumber}
                onChange={(e) => updateDraft({ hubContactNumber: e.target.value })}
                placeholder="+91 80XXXXXXXX"
              />
            </div>
            <div className="sm:col-span-2">
              <FieldLabel label="Hub Address" />
              <Input
                value={draft.hubAddress}
                onChange={(e) => updateDraft({ hubAddress: e.target.value })}
                placeholder="Hub street address & landmark"
              />
            </div>
            <div>
              <FieldLabel label="Working Area / Locality" />
              <Input
                value={draft.workingAreaLocality}
                onChange={(e) => updateDraft({ workingAreaLocality: e.target.value })}
                placeholder="e.g. Koramangala"
              />
            </div>
            <div>
              <FieldLabel label="Preferred Delivery Area" />
              <Input
                value={draft.preferredDeliveryArea}
                onChange={(e) => updateDraft({ preferredDeliveryArea: e.target.value })}
                placeholder="e.g. HSR Layout / Indiranagar"
              />
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          STEP 4: DELIVERY WORK INFORMATION
      ==================================================================== */}
      {draft.step === 4 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-5">
          <h3 className="text-base font-bold text-slate-950">Step 4 – Delivery Work Information</h3>

          <div>
            <FieldLabel
              label="What type of delivery work do you perform?"
              hint="Select one"
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DELIVERY_WORK_TYPES.map((wt) => {
                const selected = draft.deliveryWorkType === wt;
                return (
                  <button
                    key={wt}
                    type="button"
                    onClick={() => updateDraft({ deliveryWorkType: wt })}
                    className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold text-left border transition-colors ${
                      selected
                        ? 'bg-[#C8F23A] text-slate-950 border-[#C8F23A]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#84CC16]'
                    }`}
                  >
                    {wt}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel label="Average Daily Riding Distance (KM)" />
              <Input
                type="number"
                value={draft.avgDailyDistanceKm}
                onChange={(e) => updateDraft({ avgDailyDistanceKm: e.target.value })}
                placeholder="e.g. 80"
              />
            </div>
            <div>
              <FieldLabel label="Average Working Hours" />
              <Input
                type="number"
                value={draft.avgWorkingHours}
                onChange={(e) => updateDraft({ avgWorkingHours: e.target.value })}
                placeholder="e.g. 9"
              />
            </div>
            <div>
              <FieldLabel label="Working Days Per Week" />
              <Input
                type="number"
                min={1}
                max={7}
                value={draft.workingDaysPerWeek}
                onChange={(e) => updateDraft({ workingDaysPerWeek: e.target.value })}
                placeholder="e.g. 6"
              />
            </div>
            <div>
              <FieldLabel label="Preferred Working Shift" />
              <Select
                value={draft.preferredShift || ''}
                onChange={(e) =>
                  updateDraft({ preferredShift: e.target.value as Driver['preferredShift'] })
                }
              >
                <option value="">Select shift...</option>
                {SHIFTS.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          STEP 5: DRIVING & VEHICLE INFORMATION
      ==================================================================== */}
      {draft.step === 5 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-950">Step 5 – Driving &amp; Vehicle Information</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel label="Driving Experience" />
              <Input
                value={draft.drivingExperience}
                onChange={(e) => updateDraft({ drivingExperience: e.target.value })}
                placeholder="e.g. 3 Years"
              />
            </div>
            <div>
              <FieldLabel label="Current Vehicle Type" />
              <Select
                value={draft.currentVehicleType || ''}
                onChange={(e) =>
                  updateDraft({
                    currentVehicleType: e.target.value as Driver['currentVehicleType'],
                  })
                }
              >
                <option value="">Select current vehicle...</option>
                {VEHICLE_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Do you have a valid Driving Licence?
              </span>
              <div className="inline-flex rounded-xl bg-slate-50 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => updateDraft({ hasValidDl: true })}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold ${
                    draft.hasValidDl ? 'bg-[#C8F23A] text-slate-950' : 'text-slate-500'
                  }`}
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => updateDraft({ hasValidDl: false })}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold ${
                    !draft.hasValidDl ? 'bg-slate-200 text-slate-950' : 'text-slate-500'
                  }`}
                >
                  No
                </button>
              </div>
            </div>

            {draft.hasValidDl && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <FieldLabel label="Driving Licence Number" required />
                  <Input
                    value={draft.dlNumber}
                    onChange={(e) => updateDraft({ dlNumber: e.target.value.toUpperCase() })}
                    placeholder="e.g. KA01 20200048192"
                  />
                </div>
                <div>
                  <FieldLabel label="Licence Expiry Date" />
                  <Input
                    type="date"
                    value={draft.dlExpiryDate}
                    onChange={(e) => updateDraft({ dlExpiryDate: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-950">Driving Licence Document Upload</p>
                    <p className="text-[11px] text-slate-500">
                      {draft.documents.driving_licence.originalFilename ||
                        'PDF / JPG / PNG (syncs with Step 6 KYC)'}
                    </p>
                  </div>
                  <label className="px-3.5 py-2 rounded-xl bg-[#ECFCCB] text-[#3F6212] text-xs font-bold cursor-pointer hover:bg-[#D9F99D] shrink-0">
                    {uploadingKey === 'driving_licence'
                      ? 'Uploading...'
                      : draft.documents.driving_licence.originalFilename
                      ? 'Replace'
                      : 'Upload DL'}
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleKycDocUpload('driving_licence', f);
                      }}
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          STEP 6: KYC & DOCUMENT UPLOAD
      ==================================================================== */}
      {draft.step === 6 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-950 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#3F6212]" />
              Step 6 – KYC &amp; Document Upload
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sensitive documents are stored securely in private storage.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {KYC_DOCS.map((docMeta) => {
              const doc = draft.documents[docMeta.key];
              const isUploaded = Boolean(doc?.storagePath);
              return (
                <div
                  key={docMeta.key}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-950">{docMeta.label}</span>
                      <StatusBadge status={doc?.verificationStatus || 'Not Uploaded'} />
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {doc?.originalFilename ? doc.originalFilename : docMeta.hint}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isUploaded && doc?.url && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            title: docMeta.label,
                            url: doc.url!,
                            mime: doc.mimeType,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:text-slate-950"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                    )}

                    <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#ECFCCB] text-[#3F6212] text-xs font-bold cursor-pointer hover:bg-[#D9F99D]">
                      {uploadingKey === docMeta.key ? (
                        'Uploading...'
                      ) : isUploaded ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5" />
                          Replace
                        </>
                      ) : (
                        <>
                          <UploadCloud className="w-3.5 h-3.5" />
                          Upload
                        </>
                      )}
                      <input
                        type="file"
                        accept="application/pdf,image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleKycDocUpload(docMeta.key, f);
                        }}
                      />
                    </label>

                    {isUploaded && (
                      <button
                        type="button"
                        onClick={() => handleRemoveKycDoc(docMeta.key)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-100"
                        title="Delete document"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ====================================================================
          STEP 7: FINAL REVIEW & SUBMISSION
      ==================================================================== */}
      {draft.step === 7 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-5 space-y-5">
          <h3 className="text-base font-bold text-slate-950">Step 7 – Final Review &amp; Submission</h3>

          {[
            {
              step: 1,
              title: 'Personal Information',
              rows: [
                ['Full Name', draft.fullName],
                ['Mobile (+91)', `+91 ${draft.mobileDigits} ${draft.otpVerified ? '(Verified)' : ''}`],
                ['Email', `${draft.email || '—'} ${draft.emailVerified ? '(Verified)' : ''}`],
                ['Location', `${draft.city || '—'}, ${draft.state || '—'} ${draft.pinCode || ''}`],
                ['Emergency Contact', `${draft.emergencyContactName || '—'} (${draft.emergencyContactNumber || '—'})`],
              ],
            },
            {
              step: 2,
              title: 'Employment Information',
              rows: [
                ['Currently Working', draft.currentlyWorking],
                [
                  'Company',
                  draft.currentlyWorking === 'Yes'
                    ? draft.deliveryCompany === 'Other'
                      ? draft.otherCompanyName
                      : draft.deliveryCompany || '—'
                    : 'N/A',
                ],
                ['Job Role / Type', `${draft.jobRole || '—'} • ${draft.employmentType || '—'}`],
              ],
            },
            {
              step: 3,
              title: 'Working Location',
              rows: [
                ['Hub / City', `${draft.hubName || '—'} (${draft.workingCity || '—'}, ${draft.workingState || '—'})`],
                ['Preferred Area', draft.preferredDeliveryArea || draft.workingAreaLocality || '—'],
              ],
            },
            {
              step: 4,
              title: 'Delivery Work',
              rows: [
                ['Work Type', draft.deliveryWorkType || '—'],
                ['Daily KM / Shift', `${draft.avgDailyDistanceKm || '—'} km • ${draft.preferredShift || '—'}`],
              ],
            },
            {
              step: 5,
              title: 'Driving & Vehicle Info',
              rows: [
                ['Valid DL', draft.hasValidDl ? `Yes (${draft.dlNumber || '—'})` : 'No'],
                ['Current Vehicle', draft.currentVehicleType || '—'],
              ],
            },
            {
              step: 6,
              title: 'KYC Documents',
              rows: KYC_DOCS.map((k) => [
                k.label,
                draft.documents[k.key]?.verificationStatus || 'Not Uploaded',
              ]),
            },
          ].map((sec) => (
            <div
              key={sec.step}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#3F6212]">
                  {sec.title}
                </h4>
                <button
                  type="button"
                  onClick={() => updateDraft({ step: sec.step })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-950"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit
                </button>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-1.5 gap-x-4 text-xs">
                {sec.rows.map(([k, v]) => (
                  <div key={k} className="flex justify-between sm:block">
                    <dt className="text-slate-400">{k}</dt>
                    <dd className="text-slate-950 font-medium">{v || '—'}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}

          {/* Subscription Plan Selection during Onboarding */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#3F6212]">
                Subscription Plan Selection {activePlans.length > 0 ? '*' : ''}
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose the driver&apos;s Daily, Weekly, or Monthly billing plan before submitting.
              </p>
            </div>
            <PlanPreviewSelector
              plans={subscriptionPlans}
              selectedPlanId={draft.selectedPlanId || ''}
              onSelectPlanId={(planId) => updateDraft({ selectedPlanId: planId })}
              startDateMode={draft.planStartDateMode || 'today'}
              onStartDateModeChange={(mode) => updateDraft({ planStartDateMode: mode })}
              customStartDate={draft.planCustomStartDate || todayYmd()}
              onCustomStartDateChange={(date) => updateDraft({ planCustomStartDate: date })}
              prorationMode={draft.planProrationMode || 'prorated'}
              onProrationModeChange={(mode) => updateDraft({ planProrationMode: mode })}
            />
          </div>

          <div className="space-y-3 pt-2">
            <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.acceptedTerms}
                onChange={(e) => updateDraft({ acceptedTerms: e.target.checked })}
                className="mt-0.5 accent-[#C8F23A]"
              />
              <span>
                I accept the <strong className="text-slate-950">Slick Electric Terms &amp; Conditions</strong>{' '}
                and confirm all provided details are accurate.
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.acceptedPrivacy}
                onChange={(e) => updateDraft({ acceptedPrivacy: e.target.checked })}
                className="mt-0.5 accent-[#C8F23A]"
              />
              <span>
                I accept the <strong className="text-slate-950">Privacy Policy</strong> and consent to
                KYC verification and syncing my driver profile with the Slick Electric app.
              </span>
            </label>
          </div>
        </div>
      )}

      {/* Bottom Stepper Navigation */}
      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={draft.step === 1 ? onClose : goPrev}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-100"
        >
          <ArrowLeft className="w-4 h-4" />
          {draft.step === 1 ? 'Cancel' : 'Previous'}
        </button>

        {draft.step < 7 ? (
          <button
            type="button"
            onClick={goNext}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-xs sm:text-sm font-bold"
          >
            Continue
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={handleFinalSubmit}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#d6f863] text-slate-950 text-xs sm:text-sm font-bold disabled:opacity-50"
          >
            {submitting ? 'Submitting...' : 'Submit Application'}
          </button>
        )}
      </div>

      {/* Document Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="max-w-3xl w-full rounded-2xl bg-white border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <p className="text-sm font-semibold text-slate-950 flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#3F6212]" />
                {previewDoc.title}
              </p>
              <button
                onClick={() => setPreviewDoc(null)}
                className="p-1 text-slate-500 hover:text-slate-950"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-black flex items-center justify-center max-h-[75vh]">
              {previewDoc.mime?.startsWith('image/') ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  className="max-h-[68vh] object-contain rounded-lg"
                />
              ) : (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.title}
                  className="w-full h-[65vh] rounded-lg bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
