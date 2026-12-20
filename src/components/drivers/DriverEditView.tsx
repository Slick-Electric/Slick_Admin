import React, { useState } from 'react';
import {
  ArrowLeft,
  Bike,
  Briefcase,
  Eye,
  Mail,
  MapPin,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Unlink,
  UploadCloud,
  User,
} from 'lucide-react';
import type {
  Battery,
  Charger,
  ComponentAssignment,
  DepositSettings,
  DocumentVerificationStatus,
  Driver,
  DriverApplicationStatus,
  DriverDocType,
  SubscriptionPlan,
  Vehicle,
} from '../../types';
import { api, uploadMediaFile, validateMediaFile } from '../../services/api';
import { lookupIndianPinCode } from '../../utils/pincodeLookup';
import {
  getAssignableBatteriesForDriver,
  getAssignableChargersForDriver,
  getAssignableVehiclesForDriver,
} from '../../utils/assignments';
import { getKycApprovalProgress, isDriverKycApproved } from '../../utils/kyc';
import { FieldLabel, Input, Select, StatusBadge } from '../ui/Common';
import { DriverSubscriptionSection } from './DriverSubscriptionSection';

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

interface DriverEditViewProps {
  driver: Driver;
  drivers: Driver[];
  vehicles: Vehicle[];
  batteries: Battery[];
  chargers: Charger[];
  assignments: ComponentAssignment[];
  depositSettings: DepositSettings;
  subscriptionPlans: SubscriptionPlan[];
  appStatuses: DriverApplicationStatus[];
  docStatuses: DocumentVerificationStatus[];
  docLabels: Record<DriverDocType, string>;
  onPreviewDoc: (doc: { title: string; url: string; mime?: string }) => void;
  onCancel: () => void;
  onSaved: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export const DriverEditView: React.FC<DriverEditViewProps> = ({
  driver,
  drivers,
  vehicles,
  batteries,
  chargers,
  assignments,
  depositSettings,
  subscriptionPlans,
  appStatuses,
  docStatuses,
  docLabels,
  onPreviewDoc,
  onCancel,
  onSaved,
  onRefresh,
}) => {
  const [applicationStatus, setApplicationStatus] = useState<DriverApplicationStatus>(
    driver.applicationStatus
  );
  const [fullName, setFullName] = useState(driver.fullName || '');
  const [mobileNumber, setMobileNumber] = useState(driver.mobileNumber || '');
  const [email, setEmail] = useState(driver.email || '');
  const [alternateMobile, setAlternateMobile] = useState(driver.alternateMobile || '');
  const [dateOfBirth, setDateOfBirth] = useState(driver.dateOfBirth || '');
  const [gender, setGender] = useState<Driver['gender']>(driver.gender || '');
  const [profilePhotoPath, setProfilePhotoPath] = useState(driver.profilePhotoPath || '');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(driver.profilePhotoUrl || '');
  const [residentialAddress, setResidentialAddress] = useState(
    driver.residentialAddress || ''
  );
  const [city, setCity] = useState(driver.city || '');
  const [stateName, setStateName] = useState(driver.state || '');
  const [pinCode, setPinCode] = useState(driver.pinCode || '');
  const [emergencyContactName, setEmergencyContactName] = useState(
    driver.emergencyContactName || ''
  );
  const [emergencyContactNumber, setEmergencyContactNumber] = useState(
    driver.emergencyContactNumber || ''
  );

  // Step 2: Employment
  const [currentlyWorking, setCurrentlyWorking] = useState<
    'Yes' | 'No' | 'Planning to Join'
  >(driver.currentlyWorking || 'Yes');
  const [deliveryCompany, setDeliveryCompany] = useState(driver.deliveryCompany || '');
  const [otherCompanyName, setOtherCompanyName] = useState(driver.otherCompanyName || '');
  const [employeePartnerId, setEmployeePartnerId] = useState(
    driver.employeePartnerId || ''
  );
  const [employmentType, setEmploymentType] = useState<Driver['employmentType']>(
    driver.employmentType || ''
  );
  const [jobRole, setJobRole] = useState<Driver['jobRole']>(driver.jobRole || '');
  const [workingSince, setWorkingSince] = useState(driver.workingSince || '');
  const [totalDeliveryExperience, setTotalDeliveryExperience] = useState(
    driver.totalDeliveryExperience || ''
  );

  // Step 3: Working Location
  const [workingPinCode, setWorkingPinCode] = useState(driver.workingPinCode || '');
  const [workingCity, setWorkingCity] = useState(driver.workingCity || '');
  const [workingState, setWorkingState] = useState(driver.workingState || '');
  const [hubName, setHubName] = useState(driver.hubName || '');
  const [hubBranchId, setHubBranchId] = useState(driver.hubBranchId || '');
  const [hubAddress, setHubAddress] = useState(driver.hubAddress || '');
  const [workingAreaLocality, setWorkingAreaLocality] = useState(
    driver.workingAreaLocality || ''
  );
  const [preferredDeliveryArea, setPreferredDeliveryArea] = useState(
    driver.preferredDeliveryArea || ''
  );
  const [hubContactNumber, setHubContactNumber] = useState(
    driver.hubContactNumber || ''
  );

  // Step 4: Delivery Work
  const [deliveryWorkType, setDeliveryWorkType] = useState<Driver['deliveryWorkType']>(
    driver.deliveryWorkType || ''
  );
  const [avgDailyDistanceKm, setAvgDailyDistanceKm] = useState(
    driver.avgDailyDistanceKm !== undefined && driver.avgDailyDistanceKm !== ''
      ? String(driver.avgDailyDistanceKm)
      : ''
  );
  const [avgWorkingHours, setAvgWorkingHours] = useState(
    driver.avgWorkingHours !== undefined && driver.avgWorkingHours !== ''
      ? String(driver.avgWorkingHours)
      : ''
  );
  const [workingDaysPerWeek, setWorkingDaysPerWeek] = useState(
    driver.workingDaysPerWeek !== undefined && driver.workingDaysPerWeek !== ''
      ? String(driver.workingDaysPerWeek)
      : ''
  );
  const [preferredShift, setPreferredShift] = useState<Driver['preferredShift']>(
    driver.preferredShift || ''
  );

  // Step 5: Driving & Vehicle
  const [drivingExperience, setDrivingExperience] = useState(
    driver.drivingExperience || ''
  );
  const [currentVehicleType, setCurrentVehicleType] = useState<
    Driver['currentVehicleType']
  >(driver.currentVehicleType || '');
  const [hasValidDl, setHasValidDl] = useState(Boolean(driver.hasValidDl));
  const [dlNumber, setDlNumber] = useState(driver.dlNumber || '');
  const [dlExpiryDate, setDlExpiryDate] = useState(driver.dlExpiryDate || '');
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  const [assignedVehicleId, setAssignedVehicleId] = useState(
    driver.assignedVehicleId || ''
  );
  const [assignedBatteryId, setAssignedBatteryId] = useState(
    driver.assignedBatteryId || ''
  );
  const [assignedChargerId, setAssignedChargerId] = useState(
    driver.assignedChargerId || ''
  );
  const [liveMapUrl, setLiveMapUrl] = useState(driver.liveMapUrl || '');
  const [documents, setDocuments] = useState(driver.documents);

  const [saving, setSaving] = useState(false);
  const [busyDeposit, setBusyDeposit] = useState(false);
  const [depositMsg, setDepositMsg] = useState<string | null>(null);
  const [showEmailPrompt, setShowEmailPrompt] = useState(false);
  const [driverEmailInput, setDriverEmailInput] = useState(driver.email || '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const depStatus = driver.depositStatus || 'Pending';
  const depAmt = Number(driver.depositAmountInr ?? depositSettings.fixedAmountInr ?? 5000);
  const blockedByDeposit =
    depositSettings.requireBeforeAssignment && depStatus === 'Pending';
  const kycProgress = getKycApprovalProgress({
    hasValidDl,
    currentlyWorking,
    documents,
  });
  const kycApproved = kycProgress.allApproved;
  const blockedVehicleByRules = !kycApproved || blockedByDeposit;
  const blockedComponentByRules = !kycApproved;

  const handleHomePinChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    setPinCode(clean);
    if (clean.length === 6) {
      const match = await lookupIndianPinCode(clean);
      if (match) {
        setStateName(match.state);
        setCity(match.city);
      }
    }
  };

  const handleWorkingPinChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    setWorkingPinCode(clean);
    if (clean.length === 6) {
      const match = await lookupIndianPinCode(clean);
      if (match) {
        setWorkingState(match.state);
        setWorkingCity(match.city);
      }
    }
  };

  const handleProfilePhotoUpload = async (file: File) => {
    const err = validateMediaFile(file, 'image');
    if (err) {
      setErrorMsg(err);
      return;
    }
    setUploadingKey('profile_photo');
    setErrorMsg(null);
    try {
      const record = await uploadMediaFile(file, 'driver', driver.id, 'profile_photo');
      setProfilePhotoPath(record.storagePath);
      setProfilePhotoUrl(record.url || '');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Profile photo upload failed');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleKycDocUpload = async (docType: DriverDocType, file: File) => {
    const err = validateMediaFile(file, 'document');
    if (err) {
      setErrorMsg(err);
      return;
    }
    setUploadingKey(docType);
    setErrorMsg(null);
    try {
      const record = await uploadMediaFile(file, 'driver', driver.id, docType);
      setDocuments((prev) => ({
        ...prev,
        [docType]: {
          ...prev?.[docType],
          id: record.id,
          driverId: driver.id,
          docType,
          originalFilename: record.originalFilename,
          storagePath: record.storagePath,
          mimeType: record.mimeType,
          fileSizeBytes: record.fileSizeBytes,
          url: record.url,
          verificationStatus: 'Uploaded',
          uploadedAt: record.uploadedAt,
        },
      }));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Document upload failed');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !mobileNumber.trim()) {
      setErrorMsg('Full Name and Mobile Number are required.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const wasApproved = isDriverKycApproved(driver);
      let nextStatus: DriverApplicationStatus = applicationStatus;
      if (kycApproved) {
        if (
          assignedVehicleId &&
          (nextStatus === 'Vehicle Assignment Pending' ||
            nextStatus === 'Documents Verification Pending' ||
            nextStatus === 'Registration Completed' ||
            nextStatus === 'Admin Approval Pending')
        ) {
          nextStatus = 'Active';
        } else if (
          !assignedVehicleId &&
          (nextStatus === 'Documents Verification Pending' ||
            nextStatus === 'Registration Completed' ||
            nextStatus === 'Admin Approval Pending')
        ) {
          nextStatus = 'Vehicle Assignment Pending';
        }
      } else if (
        nextStatus === 'Registration Completed' ||
        nextStatus === 'Vehicle Assignment Pending' ||
        nextStatus === 'Admin Approval Pending'
      ) {
        nextStatus = 'Documents Verification Pending';
      }

      await api.updateDriver(driver.id, {
        applicationStatus: nextStatus,
        fullName: fullName.trim(),
        mobileNumber: mobileNumber.trim(),
        email: email.trim() || undefined,
        alternateMobile: alternateMobile.trim() || undefined,
        dateOfBirth: dateOfBirth || undefined,
        gender,
        profilePhotoPath: profilePhotoPath || undefined,
        residentialAddress: residentialAddress.trim() || undefined,
        city: city.trim() || undefined,
        state: stateName.trim() || undefined,
        pinCode: pinCode.trim() || undefined,
        emergencyContactName: emergencyContactName.trim() || undefined,
        emergencyContactNumber: emergencyContactNumber.trim() || undefined,
        currentlyWorking,
        deliveryCompany: deliveryCompany.trim() || undefined,
        otherCompanyName: otherCompanyName.trim() || undefined,
        employeePartnerId: employeePartnerId.trim() || undefined,
        employmentType,
        jobRole,
        workingSince: workingSince || undefined,
        totalDeliveryExperience: totalDeliveryExperience.trim() || undefined,
        workingPinCode: workingPinCode.trim() || undefined,
        workingCity: workingCity.trim() || undefined,
        workingState: workingState.trim() || undefined,
        hubName: hubName.trim() || undefined,
        hubBranchId: hubBranchId.trim() || undefined,
        hubAddress: hubAddress.trim() || undefined,
        workingAreaLocality: workingAreaLocality.trim() || undefined,
        preferredDeliveryArea: preferredDeliveryArea.trim() || undefined,
        hubContactNumber: hubContactNumber.trim() || undefined,
        deliveryWorkType,
        avgDailyDistanceKm: avgDailyDistanceKm.trim() === '' ? '' : Number(avgDailyDistanceKm),
        avgWorkingHours: avgWorkingHours.trim() === '' ? '' : Number(avgWorkingHours),
        workingDaysPerWeek: workingDaysPerWeek.trim() === '' ? '' : Number(workingDaysPerWeek),
        preferredShift,
        drivingExperience: drivingExperience.trim() || undefined,
        currentVehicleType,
        hasValidDl,
        dlNumber: dlNumber.trim() || undefined,
        dlExpiryDate: dlExpiryDate || undefined,
        assignedVehicleId: assignedVehicleId || null,
        assignedBatteryId: assignedBatteryId || null,
        assignedChargerId: assignedChargerId || null,
        liveMapUrl: liveMapUrl.trim(),
        documents,
      });
      if (!wasApproved && kycApproved) {
        await api
          .sendKycApprovedEmails(driver.id, {
            driverName: fullName.trim(),
            driverEmail: (email || '').trim(),
            driverPhone: mobileNumber.trim(),
            slickDriverId: driver.slickDriverId,
            applicationId: driver.applicationId,
            depositStatus: depStatus,
            depositAmountInr: depAmt,
          })
          .catch(() => undefined);
      }
      await onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save driver details');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSaveAll(e)} className="space-y-6">
      {/* Top Edit Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-950"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-bold text-[#3F6212]">
                {driver.slickDriverId}
              </span>
              <span className="text-xs font-mono text-slate-400">
                ({driver.applicationId})
              </span>
            </div>
            <h2 className="text-lg font-bold text-slate-950 mt-0.5">
              Edit Driver — {driver.fullName}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          {errorMsg}
        </div>
      )}

      {/* 1. Status & Personal Information (Step 1) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <User className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            Account Status &amp; Personal Details
          </h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
          {/* Profile Photo */}
          <div className="lg:col-span-1 rounded-2xl bg-slate-50 border border-slate-200 p-4 flex lg:flex-col items-center gap-4 text-left lg:text-center">
            <div className="w-20 h-20 rounded-2xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
              {profilePhotoUrl ? (
                <img
                  src={profilePhotoUrl}
                  alt={fullName || 'Profile'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <UploadCloud className="w-7 h-7 text-slate-400" />
              )}
            </div>
            <div className="flex-1 lg:flex-none">
              <p className="text-xs font-bold text-slate-950">Profile Photo</p>
              <p className="text-[11px] text-slate-500 mt-0.5">JPG / PNG / WEBP</p>
              <label className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ECFCCB] text-[#3F6212] text-xs font-bold cursor-pointer hover:bg-[#D9F99D]">
                {uploadingKey === 'profile_photo'
                  ? 'Uploading...'
                  : profilePhotoUrl
                    ? 'Change Photo'
                    : 'Upload Photo'}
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

          <div className="lg:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <FieldLabel label="Application Status" />
              <Select
                value={applicationStatus}
                onChange={(e) =>
                  setApplicationStatus(e.target.value as DriverApplicationStatus)
                }
              >
                {appStatuses.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel label="Full Name" required />
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Driver full name"
              />
            </div>
            <div>
              <FieldLabel
                label="Mobile Number"
                hint={driver.otpVerified ? 'OTP Verified ✓' : undefined}
                required
              />
              <Input
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder="+91 98XXXXXXXX"
              />
            </div>
            <div>
              <FieldLabel
                label="Email Address"
                hint={driver.emailVerified ? 'Verified ✓' : undefined}
              />
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="driver@email.com"
              />
            </div>
            <div>
              <FieldLabel label="Alternate Mobile" />
              <Input
                value={alternateMobile}
                onChange={(e) => setAlternateMobile(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div>
              <FieldLabel label="Date of Birth" />
              <Input
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel label="Gender" />
              <Select
                value={gender || ''}
                onChange={(e) => setGender(e.target.value as Driver['gender'])}
              >
                <option value="">Select</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </Select>
            </div>
            <div>
              <FieldLabel label="PIN Code" hint="Auto-fills" />
              <Input
                value={pinCode}
                onChange={(e) => void handleHomePinChange(e.target.value)}
                placeholder="6-digit PIN"
                inputMode="numeric"
              />
            </div>
            <div>
              <FieldLabel label="State" />
              <Input value={stateName} onChange={(e) => setStateName(e.target.value)} />
            </div>
            <div>
              <FieldLabel label="City" />
              <Input value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <FieldLabel label="Residential Address" />
              <Input
                value={residentialAddress}
                onChange={(e) => setResidentialAddress(e.target.value)}
                placeholder="House no., street, landmark"
              />
            </div>
            <div>
              <FieldLabel label="Emergency Contact Name" />
              <Input
                value={emergencyContactName}
                onChange={(e) => setEmergencyContactName(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel label="Emergency Contact Number" />
              <Input
                value={emergencyContactNumber}
                onChange={(e) => setEmergencyContactNumber(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Employment Information (Step 2) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <Briefcase className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            Employment Information
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <FieldLabel label="Currently Working with Delivery Company?" />
            <Select
              value={currentlyWorking}
              onChange={(e) =>
                setCurrentlyWorking(e.target.value as 'Yes' | 'No' | 'Planning to Join')
              }
            >
              <option value="Yes">Yes</option>
              <option value="No">No</option>
              <option value="Planning to Join">Planning to Join</option>
            </Select>
          </div>
          <div>
            <FieldLabel label="Delivery Company" />
            <Select
              value={
                DELIVERY_COMPANIES.includes(
                  deliveryCompany as (typeof DELIVERY_COMPANIES)[number]
                )
                  ? deliveryCompany
                  : deliveryCompany
                    ? 'Other'
                    : ''
              }
              onChange={(e) => {
                const val = e.target.value;
                setDeliveryCompany(val);
                if (val !== 'Other') setOtherCompanyName('');
              }}
            >
              <option value="">Select company...</option>
              {DELIVERY_COMPANIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          {(deliveryCompany === 'Other' ||
            (deliveryCompany &&
              !DELIVERY_COMPANIES.includes(
                deliveryCompany as (typeof DELIVERY_COMPANIES)[number]
              ))) && (
            <div>
              <FieldLabel label="Other Company Name" />
              <Input
                value={
                  deliveryCompany === 'Other'
                    ? otherCompanyName
                    : otherCompanyName || deliveryCompany
                }
                onChange={(e) => {
                  setDeliveryCompany('Other');
                  setOtherCompanyName(e.target.value);
                }}
                placeholder="Enter company name"
              />
            </div>
          )}
          <div>
            <FieldLabel label="Employee / Delivery Partner ID" />
            <Input
              value={employeePartnerId}
              onChange={(e) => setEmployeePartnerId(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel label="Employment Type" />
            <Select
              value={employmentType || ''}
              onChange={(e) =>
                setEmploymentType(e.target.value as Driver['employmentType'])
              }
            >
              <option value="">Select type...</option>
              <option value="Full-time">Full-time</option>
              <option value="Part-time">Part-time</option>
              <option value="Freelancer">Freelancer</option>
              <option value="Independent Delivery Partner">
                Independent Delivery Partner
              </option>
            </Select>
          </div>
          <div>
            <FieldLabel label="Job Role" />
            <Select
              value={jobRole || ''}
              onChange={(e) => setJobRole(e.target.value as Driver['jobRole'])}
            >
              <option value="">Select Role</option>
              <option value="Delivery Executive">Delivery Executive</option>
              <option value="Pickup & Delivery Executive">
                Pickup &amp; Delivery Executive
              </option>
              <option value="Warehouse Associate">Warehouse Associate</option>
              <option value="Hub Operations">Hub Operations</option>
              <option value="Courier Partner">Courier Partner</option>
              <option value="Other">Other</option>
            </Select>
          </div>
          <div>
            <FieldLabel label="Working Since" />
            <Input
              type="month"
              value={workingSince}
              onChange={(e) => setWorkingSince(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel label="Total Delivery Experience" />
            <Input
              value={totalDeliveryExperience}
              onChange={(e) => setTotalDeliveryExperience(e.target.value)}
              placeholder="e.g. 1.5 Years"
            />
          </div>
        </div>
      </div>

      {/* 3. Working Location Details (Step 3) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            Working Location Details
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <FieldLabel label="Working PIN Code" hint="Auto-fills" />
            <Input
              value={workingPinCode}
              onChange={(e) => void handleWorkingPinChange(e.target.value)}
              placeholder="6-digit hub PIN code"
              inputMode="numeric"
            />
          </div>
          <div>
            <FieldLabel label="Working State" />
            <Input
              value={workingState}
              onChange={(e) => setWorkingState(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel label="Working City" />
            <Input
              value={workingCity}
              onChange={(e) => setWorkingCity(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel label="Company / Delivery Hub Name" />
            <Input value={hubName} onChange={(e) => setHubName(e.target.value)} />
          </div>
          <div>
            <FieldLabel label="Hub / Branch ID" />
            <Input
              value={hubBranchId}
              onChange={(e) => setHubBranchId(e.target.value)}
              placeholder="e.g. KRM-04"
            />
          </div>
          <div>
            <FieldLabel label="Hub Contact Number" />
            <Input
              value={hubContactNumber}
              onChange={(e) => setHubContactNumber(e.target.value)}
              placeholder="+91 80XXXXXXXX"
            />
          </div>
          <div className="md:col-span-3">
            <FieldLabel label="Hub Address" />
            <Input
              value={hubAddress}
              onChange={(e) => setHubAddress(e.target.value)}
              placeholder="Hub street address & landmark"
            />
          </div>
          <div>
            <FieldLabel label="Working Area / Locality" />
            <Input
              value={workingAreaLocality}
              onChange={(e) => setWorkingAreaLocality(e.target.value)}
              placeholder="e.g. Koramangala"
            />
          </div>
          <div className="md:col-span-2">
            <FieldLabel label="Preferred Delivery Area" />
            <Input
              value={preferredDeliveryArea}
              onChange={(e) => setPreferredDeliveryArea(e.target.value)}
              placeholder="e.g. HSR Layout / Indiranagar"
            />
          </div>
        </div>
      </div>

      {/* 4. Delivery Work & Driving Information (Steps 4 & 5) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <Bike className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            Delivery Work &amp; Driving Details
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <FieldLabel label="Delivery Work Type" />
            <Select
              value={deliveryWorkType || ''}
              onChange={(e) =>
                setDeliveryWorkType(e.target.value as Driver['deliveryWorkType'])
              }
            >
              <option value="">Select</option>
              <option value="Quick Commerce">Quick Commerce</option>
              <option value="E-commerce Parcel Delivery">E-commerce Parcel Delivery</option>
              <option value="Food Delivery">Food Delivery</option>
              <option value="Grocery Delivery">Grocery Delivery</option>
              <option value="Courier / Logistics">Courier / Logistics</option>
              <option value="Pickup & Drop">Pickup &amp; Drop</option>
              <option value="Warehouse to Customer">Warehouse to Customer</option>
              <option value="Other">Other</option>
            </Select>
          </div>
          <div>
            <FieldLabel label="Avg Daily Riding Distance (KM)" />
            <Input
              type="number"
              value={avgDailyDistanceKm}
              onChange={(e) => setAvgDailyDistanceKm(e.target.value)}
              placeholder="e.g. 80"
            />
          </div>
          <div>
            <FieldLabel label="Avg Working Hours" />
            <Input
              type="number"
              value={avgWorkingHours}
              onChange={(e) => setAvgWorkingHours(e.target.value)}
              placeholder="e.g. 9"
            />
          </div>
          <div>
            <FieldLabel label="Working Days Per Week" />
            <Input
              type="number"
              min={1}
              max={7}
              value={workingDaysPerWeek}
              onChange={(e) => setWorkingDaysPerWeek(e.target.value)}
              placeholder="e.g. 6"
            />
          </div>
          <div>
            <FieldLabel label="Preferred Working Shift" />
            <Select
              value={preferredShift || ''}
              onChange={(e) =>
                setPreferredShift(e.target.value as Driver['preferredShift'])
              }
            >
              <option value="">Select</option>
              <option value="Morning">Morning</option>
              <option value="Afternoon">Afternoon</option>
              <option value="Evening">Evening</option>
              <option value="Night">Night</option>
              <option value="Flexible">Flexible</option>
            </Select>
          </div>
          <div>
            <FieldLabel label="Driving Experience" />
            <Input
              value={drivingExperience}
              onChange={(e) => setDrivingExperience(e.target.value)}
              placeholder="e.g. 3 Years"
            />
          </div>
          <div>
            <FieldLabel label="Current Vehicle Type" />
            <Select
              value={currentVehicleType || ''}
              onChange={(e) =>
                setCurrentVehicleType(e.target.value as Driver['currentVehicleType'])
              }
            >
              <option value="">Select current vehicle...</option>
              <option value="Petrol Bike">Petrol Bike</option>
              <option value="Electric Bike">Electric Bike</option>
              <option value="Electric Scooter">Electric Scooter</option>
              <option value="Bicycle">Bicycle</option>
              <option value="Company Vehicle">Company Vehicle</option>
              <option value="No Vehicle">No Vehicle</option>
            </Select>
          </div>
          <div>
            <FieldLabel label="Valid Driving Licence?" />
            <Select
              value={hasValidDl ? 'yes' : 'no'}
              onChange={(e) => setHasValidDl(e.target.value === 'yes')}
            >
              <option value="yes">Valid DL</option>
              <option value="no">No Valid DL</option>
            </Select>
          </div>
          {hasValidDl && (
            <>
              <div>
                <FieldLabel label="Driving Licence Number" />
                <Input
                  value={dlNumber}
                  onChange={(e) => setDlNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. KA01 20200048192"
                />
              </div>
              <div>
                <FieldLabel label="Licence Expiry Date" />
                <Input
                  type="date"
                  value={dlExpiryDate}
                  onChange={(e) => setDlExpiryDate(e.target.value)}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* 3. Fleet Assignment & Security Deposit */}
      <div className="rounded-2xl border border-[#BEF264] bg-[#F7FEE7] p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#C8F23A] text-slate-950 flex items-center justify-center">
            <Smartphone className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-950">
              Fleet Assignment, Deposit &amp; Subscription
            </h3>
            <p className="text-xs text-slate-500">
              Changes sync automatically with the Slick Driver mobile app.
            </p>
          </div>
        </div>

        {/* Security Deposit Box */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <StatusBadge status={depStatus} />
              <div className="text-xs">
                <span className="font-bold text-slate-950">
                  Security Deposit: ₹{depAmt.toLocaleString('en-IN')}
                </span>
                <span className="text-slate-500 ml-2">
                  {blockedByDeposit
                    ? 'Send Razorpay link to activate driver & assign vehicle, or skip.'
                    : depStatus === 'Paid'
                    ? `Paid via ${driver.depositPaymentMethod || 'Razorpay'}${
                        driver.depositTransactionRef
                          ? ` (${driver.depositTransactionRef})`
                          : ''
                      }`
                    : 'Deposit skipped — vehicle assignment unlocked.'}
                </span>
              </div>
            </div>
            {depStatus === 'Pending' && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busyDeposit}
                  onClick={async () => {
                    const targetEmail = (email || driver.email || driverEmailInput || '').trim();
                    if (!targetEmail) {
                      setShowEmailPrompt(true);
                      return;
                    }
                    setBusyDeposit(true);
                    setDepositMsg(null);
                    try {
                      const res = await api.sendDepositPaymentLink({
                        driverId: driver.id,
                        driverName: fullName || driver.fullName,
                        driverEmail: targetEmail,
                        driverPhone: mobileNumber || driver.mobileNumber,
                        amountInr: depAmt,
                      });
                      setShowEmailPrompt(false);
                      setDepositMsg(`${res.message} — Link: ${res.shortUrl}`);
                      await onRefresh();
                    } catch (err) {
                      setDepositMsg(
                        err instanceof Error ? err.message : 'Failed to send deposit email'
                      );
                    } finally {
                      setBusyDeposit(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 text-[#C8F23A] text-xs font-bold hover:bg-slate-800"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email Pay Link (₹{depAmt.toLocaleString('en-IN')})
                </button>
                <button
                  type="button"
                  disabled={busyDeposit}
                  onClick={async () => {
                    setBusyDeposit(true);
                    setDepositMsg(null);
                    try {
                      const res = await api.syncRazorpayStatus({
                        driverId: driver.id,
                        paymentLinkId: driver.razorpayPaymentLinkId || '',
                      });
                      setDepositMsg(
                        res.paid
                          ? 'Payment verified via Razorpay! Deposit marked Paid.'
                          : `Razorpay status: ${res.status}`
                      );
                      await onRefresh();
                    } catch (err) {
                      setDepositMsg(
                        err instanceof Error ? err.message : 'Unable to check Razorpay status'
                      );
                    } finally {
                      setBusyDeposit(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:border-slate-900"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Check Payment
                </button>
                <button
                  type="button"
                  disabled={busyDeposit}
                  onClick={async () => {
                    setBusyDeposit(true);
                    try {
                      await api.updateDriverDeposit(driver.id, {
                        action: 'pay',
                        amountInr: depAmt,
                        paymentMethod: 'UPI',
                      });
                      await onRefresh();
                    } finally {
                      setBusyDeposit(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#C8F23A] text-slate-950 text-xs font-bold"
                >
                  Mark Paid
                </button>
                <button
                  type="button"
                  disabled={busyDeposit}
                  onClick={async () => {
                    setBusyDeposit(true);
                    try {
                      await api.updateDriverDeposit(driver.id, {
                        action: 'skip',
                        amountInr: depAmt,
                      });
                      await onRefresh();
                    } finally {
                      setBusyDeposit(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold hover:border-slate-900"
                >
                  Skip Deposit
                </button>
              </div>
            )}
          </div>

          {showEmailPrompt && !email && (
            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
              <Input
                type="email"
                value={driverEmailInput}
                onChange={(e) => setDriverEmailInput(e.target.value)}
                placeholder="Enter driver email to send Razorpay payment link"
              />
              <button
                type="button"
                disabled={busyDeposit || !driverEmailInput.trim()}
                onClick={async () => {
                  setBusyDeposit(true);
                  setDepositMsg(null);
                  try {
                    const res = await api.sendDepositPaymentLink({
                      driverId: driver.id,
                      driverName: fullName || driver.fullName,
                      driverEmail: driverEmailInput.trim(),
                      driverPhone: mobileNumber || driver.mobileNumber,
                      amountInr: depAmt,
                    });
                    setShowEmailPrompt(false);
                    setDepositMsg(`${res.message} — Link: ${res.shortUrl}`);
                    await onRefresh();
                  } catch (err) {
                    setDepositMsg(
                      err instanceof Error ? err.message : 'Failed to send deposit email'
                    );
                  } finally {
                    setBusyDeposit(false);
                  }
                }}
                className="shrink-0 px-4 py-2 rounded-xl bg-[#C8F23A] text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                Send Email Link
              </button>
            </div>
          )}

          {depositMsg && (
            <p className="text-xs font-medium text-[#3F6212] bg-[#F7FEE7] border border-[#BEF264] rounded-lg px-3 py-2 break-all">
              {depositMsg}
            </p>
          )}
        </div>

        {/* Fleet Assignment Dropdowns */}
        {(() => {
          const assignableVehicles = getAssignableVehiclesForDriver(driver, drivers, vehicles);
          const assignableBatteries = getAssignableBatteriesForDriver(
            driver,
            drivers,
            batteries,
            assignments
          );
          const assignableChargers = getAssignableChargersForDriver(
            driver,
            drivers,
            chargers,
            assignments
          );
          return (
            <div className="space-y-3">
              {!kycApproved && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                  Approve all required KYC documents below ({kycProgress.verifiedCount}/
                  {kycProgress.requiredCount} verified) before assigning a vehicle, battery, or charger.
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel
                    label="Assigned Vehicle"
                    hint={
                      !kycApproved
                        ? 'Approve KYC docs first'
                        : blockedByDeposit
                          ? 'Pay or skip deposit first'
                          : undefined
                    }
                  />
                  {assignedVehicleId && (
                    <button
                      type="button"
                      onClick={() => setAssignedVehicleId('')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:text-red-700"
                    >
                      <Unlink className="w-3 h-3" />
                      Remove
                    </button>
                  )}
                </div>
                <Select
                  value={assignedVehicleId}
                  disabled={blockedVehicleByRules}
                  onChange={(e) => setAssignedVehicleId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {assignableVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.slickVehicleId} — {v.registrationNumber} ({v.brand} {v.model})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel
                    label="Assigned Battery (JBD BMS)"
                    hint={!kycApproved ? 'Approve KYC docs first' : undefined}
                  />
                  {assignedBatteryId && (
                    <button
                      type="button"
                      onClick={() => setAssignedBatteryId('')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:text-red-700"
                    >
                      <Unlink className="w-3 h-3" />
                      Remove
                    </button>
                  )}
                </div>
                <Select
                  value={assignedBatteryId}
                  disabled={blockedComponentByRules}
                  onChange={(e) => setAssignedBatteryId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {assignableBatteries.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.slickBatteryId} — {b.serialNumber}{' '}
                      {b.bmsMacAddress ? `[${b.bmsMacAddress}]` : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel
                    label="Assigned Charger"
                    hint={!kycApproved ? 'Approve KYC docs first' : undefined}
                  />
                  {assignedChargerId && (
                    <button
                      type="button"
                      onClick={() => setAssignedChargerId('')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:text-red-700"
                    >
                      <Unlink className="w-3 h-3" />
                      Remove
                    </button>
                  )}
                </div>
                <Select
                  value={assignedChargerId}
                  disabled={blockedComponentByRules}
                  onChange={(e) => setAssignedChargerId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {assignableChargers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.slickChargerId} — {c.serialNumber}
                    </option>
                  ))}
                </Select>
              </div>
              </div>
            </div>
          );
        })()}

        {/* Subscription Plan & Payment Manager */}
        <DriverSubscriptionSection
          driver={driver}
          plans={subscriptionPlans}
          onRefresh={onRefresh}
        />
      </div>

      {/* 4. Live Map Link */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            Live Driver Map &amp; GPS Tracking Link
          </h3>
        </div>
        <Input
          value={liveMapUrl}
          onChange={(e) => setLiveMapUrl(e.target.value)}
          placeholder="https://community.ajjas.com/tlshared/?tkn=..."
        />
      </div>

      {/* 5. KYC Document Verification */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            KYC &amp; Document Verification
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(Object.keys(docLabels) as DriverDocType[]).map((docKey) => {
            const doc = documents?.[docKey];
            return (
              <div
                key={docKey}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-950">
                      {docLabels[docKey]}
                    </p>
                    <p className="text-xs text-slate-400">
                      {doc?.originalFilename || 'No file uploaded'}
                    </p>
                  </div>
                  <StatusBadge status={doc?.verificationStatus || 'Not Uploaded'} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  <div className="flex items-center gap-1.5">
                    {doc?.url && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewDoc({
                            title: docLabels[docKey],
                            url: doc.url!,
                            mime: doc.mimeType,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 hover:text-slate-950"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#ECFCCB] text-[#3F6212] text-xs font-bold cursor-pointer hover:bg-[#D9F99D]">
                      {uploadingKey === docKey
                        ? 'Uploading...'
                        : doc?.url
                          ? 'Replace'
                          : 'Upload'}
                      <input
                        type="file"
                        accept="application/pdf,image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleKycDocUpload(docKey, f);
                        }}
                      />
                    </label>
                  </div>
                  <Select
                    value={doc?.verificationStatus || 'Not Uploaded'}
                    onChange={(e) => {
                      const nextSt = e.target.value as DocumentVerificationStatus;
                      setDocuments((prev) => ({
                        ...prev,
                        [docKey]: {
                          ...prev[docKey],
                          verificationStatus: nextSt,
                        },
                      }));
                    }}
                    className="w-auto text-xs py-1.5"
                  >
                    {docStatuses.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </Select>
                </div>
                {doc?.verificationStatus === 'Rejected' && (
                  <Input
                    value={doc?.rejectionReason || ''}
                    onChange={(e) => {
                      const reason = e.target.value;
                      setDocuments((prev) => ({
                        ...prev,
                        [docKey]: {
                          ...prev[docKey],
                          rejectionReason: reason,
                        },
                      }));
                    }}
                    placeholder="Rejection reason (shown to driver)"
                    className="text-xs"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Save Bar */}
      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C8F23A] hover:bg-[#bef024] text-slate-950 text-xs font-bold disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </form>
  );
};
