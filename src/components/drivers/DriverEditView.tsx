import React, { useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Eye,
  Mail,
  MapPin,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  User,
} from 'lucide-react';
import type {
  Battery,
  Charger,
  DepositSettings,
  DocumentVerificationStatus,
  Driver,
  DriverApplicationStatus,
  DriverDocType,
  SubscriptionPlan,
  Vehicle,
} from '../../types';
import { api } from '../../services/api';
import { FieldLabel, Input, Select, StatusBadge } from '../ui/Common';
import { DriverSubscriptionSection } from './DriverSubscriptionSection';

interface DriverEditViewProps {
  driver: Driver;
  vehicles: Vehicle[];
  batteries: Battery[];
  chargers: Charger[];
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
  vehicles,
  batteries,
  chargers,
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

  const [deliveryCompany, setDeliveryCompany] = useState(driver.deliveryCompany || '');
  const [otherCompanyName, setOtherCompanyName] = useState(driver.otherCompanyName || '');
  const [employeePartnerId, setEmployeePartnerId] = useState(
    driver.employeePartnerId || ''
  );
  const [jobRole, setJobRole] = useState<Driver['jobRole']>(driver.jobRole || '');
  const [hubName, setHubName] = useState(driver.hubName || '');
  const [workingCity, setWorkingCity] = useState(driver.workingCity || '');
  const [workingState, setWorkingState] = useState(driver.workingState || '');
  const [deliveryWorkType, setDeliveryWorkType] = useState<Driver['deliveryWorkType']>(
    driver.deliveryWorkType || ''
  );
  const [preferredShift, setPreferredShift] = useState<Driver['preferredShift']>(
    driver.preferredShift || ''
  );
  const [hasValidDl, setHasValidDl] = useState(Boolean(driver.hasValidDl));
  const [dlNumber, setDlNumber] = useState(driver.dlNumber || '');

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

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !mobileNumber.trim()) {
      setErrorMsg('Full Name and Mobile Number are required.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const nextStatus =
        assignedVehicleId && applicationStatus === 'Vehicle Assignment Pending'
          ? 'Active'
          : applicationStatus;

      await api.updateDriver(driver.id, {
        applicationStatus: nextStatus,
        fullName: fullName.trim(),
        mobileNumber: mobileNumber.trim(),
        email: email.trim() || undefined,
        alternateMobile: alternateMobile.trim() || undefined,
        dateOfBirth: dateOfBirth || undefined,
        gender,
        residentialAddress: residentialAddress.trim() || undefined,
        city: city.trim() || undefined,
        state: stateName.trim() || undefined,
        pinCode: pinCode.trim() || undefined,
        emergencyContactName: emergencyContactName.trim() || undefined,
        emergencyContactNumber: emergencyContactNumber.trim() || undefined,
        deliveryCompany: deliveryCompany.trim() || undefined,
        otherCompanyName: otherCompanyName.trim() || undefined,
        employeePartnerId: employeePartnerId.trim() || undefined,
        jobRole,
        hubName: hubName.trim() || undefined,
        workingCity: workingCity.trim() || undefined,
        workingState: workingState.trim() || undefined,
        deliveryWorkType,
        preferredShift,
        hasValidDl,
        dlNumber: dlNumber.trim() || undefined,
        assignedVehicleId: assignedVehicleId || undefined,
        assignedBatteryId: assignedBatteryId || undefined,
        assignedChargerId: assignedChargerId || undefined,
        liveMapUrl: liveMapUrl.trim(),
        documents,
      });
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

      {/* 1. Status & Personal Information */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <User className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            Account Status &amp; Personal Details
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
            <FieldLabel label="Mobile Number" required />
            <Input
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              placeholder="+91 98XXXXXXXX"
            />
          </div>
          <div>
            <FieldLabel label="Email Address" />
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
          <div className="md:col-span-2">
            <FieldLabel label="Residential Address" />
            <Input
              value={residentialAddress}
              onChange={(e) => setResidentialAddress(e.target.value)}
              placeholder="Street, area"
            />
          </div>
          <div>
            <FieldLabel label="City" />
            <Input value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div>
            <FieldLabel label="State" />
            <Input value={stateName} onChange={(e) => setStateName(e.target.value)} />
          </div>
          <div>
            <FieldLabel label="Pin Code" />
            <Input value={pinCode} onChange={(e) => setPinCode(e.target.value)} />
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

      {/* 2. Employment & Hub */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <Briefcase className="w-4 h-4 text-[#3F6212]" />
          <h3 className="text-sm font-bold text-slate-950">
            Employment, Hub &amp; Driving Licence
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <FieldLabel label="Delivery Company" />
            <Input
              value={deliveryCompany}
              onChange={(e) => setDeliveryCompany(e.target.value)}
              placeholder="e.g. Zepto, Swiggy"
            />
          </div>
          <div>
            <FieldLabel label="Partner ID" />
            <Input
              value={employeePartnerId}
              onChange={(e) => setEmployeePartnerId(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel label="Job Role" />
            <Select
              value={jobRole || ''}
              onChange={(e) => setJobRole(e.target.value as Driver['jobRole'])}
            >
              <option value="">Select Role</option>
              <option value="Delivery Executive">Delivery Executive</option>
              <option value="Pickup & Delivery Executive">Pickup &amp; Delivery Executive</option>
              <option value="Warehouse Associate">Warehouse Associate</option>
              <option value="Hub Operations">Hub Operations</option>
              <option value="Courier Partner">Courier Partner</option>
              <option value="Other">Other</option>
            </Select>
          </div>
          <div>
            <FieldLabel label="Working Hub" />
            <Input value={hubName} onChange={(e) => setHubName(e.target.value)} />
          </div>
          <div>
            <FieldLabel label="Working City" />
            <Input
              value={workingCity}
              onChange={(e) => setWorkingCity(e.target.value)}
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
            <FieldLabel label="Work Type" />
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
            <FieldLabel label="Preferred Shift" />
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
            <FieldLabel label="Driving Licence" />
            <Select
              value={hasValidDl ? 'yes' : 'no'}
              onChange={(e) => setHasValidDl(e.target.value === 'yes')}
            >
              <option value="yes">Valid DL</option>
              <option value="no">No Valid DL</option>
            </Select>
          </div>
          {hasValidDl && (
            <div>
              <FieldLabel label="DL Number" />
              <Input value={dlNumber} onChange={(e) => setDlNumber(e.target.value)} />
            </div>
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
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <FieldLabel
              label="Assigned Vehicle"
              hint={blockedByDeposit ? 'Pay or skip deposit first' : undefined}
            />
            <Select
              value={assignedVehicleId}
              disabled={blockedByDeposit}
              onChange={(e) => setAssignedVehicleId(e.target.value)}
            >
              <option value="">Unassigned</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.slickVehicleId} — {v.registrationNumber} ({v.brand} {v.model})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <FieldLabel label="Assigned Battery (JBD BMS)" />
            <Select
              value={assignedBatteryId}
              onChange={(e) => setAssignedBatteryId(e.target.value)}
            >
              <option value="">Unassigned</option>
              {batteries.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.slickBatteryId} — {b.serialNumber}{' '}
                  {b.bmsMacAddress ? `[${b.bmsMacAddress}]` : ''}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <FieldLabel label="Assigned Charger" />
            <Select
              value={assignedChargerId}
              onChange={(e) => setAssignedChargerId(e.target.value)}
            >
              <option value="">Unassigned</option>
              {chargers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.slickChargerId} — {c.serialNumber}
                </option>
              ))}
            </Select>
          </div>
        </div>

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

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  <div>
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
