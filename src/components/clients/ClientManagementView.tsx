import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BatteryCharging,
  Bike,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Film,
  IndianRupee,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import type {
  Battery,
  ClientAccount,
  ClientIssueReport,
  ClientIssueStatus,
  Vehicle,
} from '../../types';
import { api, generateNextClientCode, MAX_CLIENT_VIDEO_BYTES } from '../../services/api';
import { EmptyState, Input, Select } from '../ui/Common';

interface ClientManagementViewProps {
  clients: ClientAccount[];
  clientIssues: ClientIssueReport[];
  vehicles: Vehicle[];
  batteries: Battery[];
  onRefresh: () => Promise<void>;
}

function formatAadhaar(digits: string, revealed: boolean): string {
  const clean = String(digits || '').replace(/\D/g, '').slice(0, 12);
  if (!clean) return '—';
  if (!revealed) return `XXXX XXXX ${clean.slice(-4)}`;
  return clean.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatMb(bytes?: number): string {
  if (!bytes) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function computeEndDate(startDate: string, durationDays: number): string {
  const base = startDate ? new Date(`${startDate}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  base.setUTCDate(base.getUTCDate() + Math.max(1, Math.round(durationDays || 1)));
  return base.toISOString().slice(0, 10);
}

function estimateRangeFromBattery(b?: Battery): number {
  if (!b) return 80;
  const ahMatch = String(b.capacityAh || '').match(/(\d+(\.\d+)?)/);
  const vMatch = String(b.voltage || '').match(/(\d+(\.\d+)?)/);
  const ah = ahMatch ? Number(ahMatch[1]) : 0;
  const v = vMatch ? Number(vMatch[1]) : 0;
  if (ah > 0 && v > 0) {
    const kwh = (v * ah) / 1000;
    return Math.max(25, Math.round(kwh * 38));
  }
  if (ah > 0) return Math.max(25, Math.round(ah * 2.4));
  return 80;
}

const LabeledInput: React.FC<
  React.InputHTMLAttributes<HTMLInputElement> & { label: string }
> = ({ label, ...rest }) => (
  <label className="block space-y-1">
    <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
      {label}
    </span>
    <Input {...rest} />
  </label>
);

export const ClientManagementView: React.FC<ClientManagementViewProps> = ({
  clients,
  clientIssues,
  vehicles,
  batteries,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'clients' | 'issues'>('clients');
  const [search, setSearch] = useState('');
  const [revealedAadhaar, setRevealedAadhaar] = useState<Record<string, boolean>>({});
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit Client Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientAccount | null>(null);
  const [clientCode, setClientCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [hasDeposit, setHasDeposit] = useState(false);
  const [depositAmountInr, setDepositAmountInr] = useState('');
  const [initialAmountPaidInr, setInitialAmountPaidInr] = useState('');
  const [durationDays, setDurationDays] = useState('30');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [savingClient, setSavingClient] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Assign Vehicle & 360° Video Modal
  const [assignClient, setAssignClient] = useState<ClientAccount | null>(null);
  const [vehicleMode, setVehicleMode] = useState<'dropdown' | 'manual'>('dropdown');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [manualVehicleNumber, setManualVehicleNumber] = useState('');
  const [batteryMode, setBatteryMode] = useState<'none' | 'dropdown' | 'manual'>('none');
  const [selectedBatteryId, setSelectedBatteryId] = useState('');
  const [manualBatterySerial, setManualBatterySerial] = useState('');
  const [manualBatteryVoltage, setManualBatteryVoltage] = useState('60V');
  const [manualBatteryCapacityAh, setManualBatteryCapacityAh] = useState('30Ah');
  const [manualBatteryRangeKm, setManualBatteryRangeKm] = useState('80');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoPath, setVideoPath] = useState('');
  const [videoName, setVideoName] = useState('');
  const [videoSizeBytes, setVideoSizeBytes] = useState<number | undefined>(undefined);
  const [videoUploadedAt, setVideoUploadedAt] = useState<string | undefined>(undefined);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [savingAssign, setSavingAssign] = useState(false);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const cameraVideoInputRef = useRef<HTMLInputElement>(null);

  // Video Preview Modal
  const [previewVideoClient, setPreviewVideoClient] = useState<ClientAccount | null>(null);

  // Issue Admin Note editing
  const [issueDraftNotes, setIssueDraftNotes] = useState<Record<string, string>>({});

  const openIssuesCount = useMemo(
    () => clientIssues.filter((i) => i.status !== 'Resolved').length,
    [clientIssues]
  );

  const totalInitialPaid = useMemo(
    () => clients.reduce((sum, c) => sum + Number(c.initialAmountPaidInr || 0), 0),
    [clients]
  );

  const assignedVehiclesCount = useMemo(
    () => clients.filter((c) => Boolean(c.vehicleNumber)).length,
    [clients]
  );

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.clientCode.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.vehicleNumber || '').toLowerCase().includes(q) ||
        (c.batterySerial || '').toLowerCase().includes(q)
    );
  }, [clients, search]);

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clientIssues;
    return clientIssues.filter(
      (i) =>
        i.clientName.toLowerCase().includes(q) ||
        i.clientCode.toLowerCase().includes(q) ||
        i.subject.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        (i.vehicleNumber || '').toLowerCase().includes(q)
    );
  }, [clientIssues, search]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 4000);
  };

  const openCreateModal = () => {
    setEditingClient(null);
    setClientCode(generateNextClientCode(clients));
    setName('');
    setEmail('');
    setPhone('');
    setAadhaarNumber('');
    setHasDeposit(false);
    setDepositAmountInr('');
    setInitialAmountPaidInr('');
    setDurationDays('30');
    setStartDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (c: ClientAccount) => {
    setEditingClient(c);
    setClientCode(c.clientCode);
    setName(c.name);
    setEmail(c.email);
    setPhone(c.phone);
    setAadhaarNumber(c.aadhaarNumber);
    setHasDeposit(c.hasDeposit);
    setDepositAmountInr(c.hasDeposit ? String(c.depositAmountInr || '') : '');
    setInitialAmountPaidInr(String(c.initialAmountPaidInr || ''));
    setDurationDays(String(c.durationDays || 30));
    setStartDate(c.startDate || new Date().toISOString().slice(0, 10));
    setNotes(c.notes || '');
    setFormError(null);
    setFormOpen(true);
  };

  const openAssignModal = (c: ClientAccount) => {
    setAssignClient(c);
    const hasFleetMatch = c.vehicleId && vehicles.some((v) => v.id === c.vehicleId);
    setVehicleMode(c.vehicleMode === 'manual' ? 'manual' : hasFleetMatch ? 'dropdown' : c.vehicleNumber ? 'manual' : 'dropdown');
    setSelectedVehicleId(hasFleetMatch ? c.vehicleId || '' : '');
    setManualVehicleNumber(c.vehicleNumber || '');

    if (c.batteryId && batteries.some((b) => b.id === c.batteryId)) {
      setBatteryMode('dropdown');
      setSelectedBatteryId(c.batteryId);
      setManualBatterySerial(c.batterySerial || '');
      setManualBatteryVoltage(c.batteryVoltage || '60V');
      setManualBatteryCapacityAh(c.batteryCapacityAh || '30Ah');
      setManualBatteryRangeKm(String(c.batteryRangeKm || 80));
    } else if (c.batterySerial) {
      setBatteryMode('manual');
      setSelectedBatteryId('');
      setManualBatterySerial(c.batterySerial);
      setManualBatteryVoltage(c.batteryVoltage || '60V');
      setManualBatteryCapacityAh(c.batteryCapacityAh || '30Ah');
      setManualBatteryRangeKm(String(c.batteryRangeKm || 80));
    } else {
      setBatteryMode('none');
      setSelectedBatteryId('');
      setManualBatterySerial('');
      setManualBatteryVoltage('60V');
      setManualBatteryCapacityAh('30Ah');
      setManualBatteryRangeKm('80');
    }

    setVideoUrl(c.vehicle360VideoUrl || '');
    setVideoPath(c.vehicle360VideoPath || '');
    setVideoName(c.vehicle360VideoName || '');
    setVideoSizeBytes(c.vehicle360VideoSizeBytes);
    setVideoUploadedAt(c.vehicle360VideoUploadedAt);
    setVideoProgress(0);
    setVideoUploading(false);
    setAssignError(null);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const cleanAadhaar = aadhaarNumber.replace(/\D/g, '').slice(0, 12);
    const cleanEmail = email.trim().toLowerCase();
    const parsedDays = Math.max(1, Math.round(Number(durationDays || 0)));

    if (!name.trim()) return setFormError('Enter client name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return setFormError('Enter a valid email ID (used to log in to the Slick app).');
    }
    if (cleanPhone.length !== 10) return setFormError('Enter a valid 10-digit phone number.');
    if (cleanAadhaar.length !== 12) return setFormError('Enter a valid 12-digit Aadhaar card number.');
    if (hasDeposit && (Number.isNaN(Number(depositAmountInr)) || Number(depositAmountInr) < 0)) {
      return setFormError('Enter a valid deposit amount.');
    }

    setSavingClient(true);
    try {
      const payload: Partial<ClientAccount> = {
        clientCode,
        name: name.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        aadhaarNumber: cleanAadhaar,
        hasDeposit,
        depositAmountInr: hasDeposit ? Math.max(0, Number(depositAmountInr || 0)) : 0,
        initialAmountPaidInr: Math.max(0, Number(initialAmountPaidInr || 0)),
        durationDays: parsedDays,
        startDate,
        endDate: computeEndDate(startDate, parsedDays),
        notes: notes.trim() || undefined,
      };

      if (editingClient) {
        await api.updateClient(editingClient.id, payload);
        setFormOpen(false);
        await onRefresh();
        flashNotice(`Updated client ${name.trim()} (${clientCode}).`);
      } else {
        const created = await api.createClient(payload);
        setFormOpen(false);
        await onRefresh();
        flashNotice(`Client ${created.name} created (${created.clientCode}). Assign a vehicle now!`);
        openAssignModal(created);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save client.');
    } finally {
      setSavingClient(false);
    }
  };

  const handleVideoSelected = async (file: File | null) => {
    if (!file || !assignClient) return;
    setAssignError(null);
    if (file.size > MAX_CLIENT_VIDEO_BYTES) {
      setAssignError(
        `Video is ${formatMb(file.size)} — maximum allowed size is 250 MB.`
      );
      return;
    }
    setVideoUploading(true);
    setVideoProgress(1);
    try {
      const uploaded = await api.uploadClientVideo(file, assignClient.id, (pct) => {
        setVideoProgress(pct);
      });
      setVideoUrl(uploaded.url);
      setVideoPath(uploaded.storagePath);
      setVideoName(uploaded.originalFilename);
      setVideoSizeBytes(uploaded.fileSizeBytes);
      setVideoUploadedAt(uploaded.uploadedAt);
      flashNotice(`360° video uploaded (${formatMb(uploaded.fileSizeBytes)}). Click Save to attach.`);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Failed to upload 360° video.');
    } finally {
      setVideoUploading(false);
    }
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignClient) return;
    setAssignError(null);

    let vehicleNumber = '';
    let vehicleId: string | undefined;
    let vehicleModel: string | undefined;

    if (vehicleMode === 'dropdown') {
      const v = vehicles.find((item) => item.id === selectedVehicleId);
      if (!v) return setAssignError('Select a vehicle number from the dropdown or switch to Manual Entry.');
      vehicleNumber = v.registrationNumber || v.slickVehicleId;
      vehicleId = v.id;
      vehicleModel = `${v.brand || ''} ${v.model || ''}`.trim() || undefined;
    } else {
      vehicleNumber = manualVehicleNumber.trim().toUpperCase();
      if (!vehicleNumber) return setAssignError('Enter the vehicle number.');
    }

    let patchBattery: Partial<ClientAccount> = {
      batteryMode: undefined,
      batteryId: undefined,
      batterySerial: undefined,
      batteryLabel: undefined,
      batteryVoltage: undefined,
      batteryCapacityAh: undefined,
      batteryRangeKm: undefined,
      batteryMacAddress: undefined,
    };

    if (batteryMode === 'dropdown' && selectedBatteryId) {
      const b = batteries.find((item) => item.id === selectedBatteryId);
      if (b) {
        patchBattery = {
          batteryMode: 'dropdown',
          batteryId: b.id,
          batterySerial: b.serialNumber || b.slickBatteryId,
          batteryLabel: `${b.brand || ''} ${b.model || ''}`.trim() || b.slickBatteryId,
          batteryVoltage: b.voltage || '60V',
          batteryCapacityAh: b.capacityAh || '30Ah',
          batteryRangeKm: estimateRangeFromBattery(b),
          batteryMacAddress: b.bmsMacAddress || undefined,
        };
      }
    } else if (batteryMode === 'manual' && manualBatterySerial.trim()) {
      patchBattery = {
        batteryMode: 'manual',
        batteryId: undefined,
        batterySerial: manualBatterySerial.trim().toUpperCase(),
        batteryLabel: `${manualBatteryVoltage.trim() || '60V'} ${manualBatteryCapacityAh.trim() || '30Ah'}`,
        batteryVoltage: manualBatteryVoltage.trim() || undefined,
        batteryCapacityAh: manualBatteryCapacityAh.trim() || undefined,
        batteryRangeKm: Math.max(10, Math.round(Number(manualBatteryRangeKm || 80))),
        batteryMacAddress: undefined,
      };
    }

    setSavingAssign(true);
    try {
      await api.updateClient(assignClient.id, {
        vehicleMode,
        vehicleId,
        vehicleNumber,
        vehicleModel,
        ...patchBattery,
        vehicle360VideoUrl: videoUrl || undefined,
        vehicle360VideoPath: videoPath || undefined,
        vehicle360VideoName: videoName || undefined,
        vehicle360VideoSizeBytes: videoUrl ? videoSizeBytes : undefined,
        vehicle360VideoUploadedAt: videoUrl ? videoUploadedAt : undefined,
      });
      setAssignClient(null);
      await onRefresh();
      flashNotice(`Saved vehicle ${vehicleNumber} for ${assignClient.name}.`);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Failed to save vehicle assignment.');
    } finally {
      setSavingAssign(false);
    }
  };

  const handleUnassignVehicle = async () => {
    if (!assignClient || !assignClient.vehicleNumber) return;
    if (
      !window.confirm(
        `Remove vehicle ${assignClient.vehicleNumber} (and linked battery / 360° video) from ${assignClient.name}?`
      )
    ) {
      return;
    }
    setAssignError(null);
    setSavingAssign(true);
    try {
      await api.updateClient(assignClient.id, {
        vehicleMode: undefined,
        vehicleId: undefined,
        vehicleNumber: undefined,
        vehicleModel: undefined,
        batteryMode: undefined,
        batteryId: undefined,
        batterySerial: undefined,
        batteryLabel: undefined,
        batteryVoltage: undefined,
        batteryCapacityAh: undefined,
        batteryRangeKm: undefined,
        batteryMacAddress: undefined,
        vehicle360VideoUrl: undefined,
        vehicle360VideoPath: undefined,
        vehicle360VideoName: undefined,
        vehicle360VideoSizeBytes: undefined,
        vehicle360VideoUploadedAt: undefined,
      });
      setAssignClient(null);
      await onRefresh();
      flashNotice(`Unassigned vehicle from ${assignClient.name}.`);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Failed to unassign vehicle.');
    } finally {
      setSavingAssign(false);
    }
  };

  const handleDeleteClient = async (c: ClientAccount) => {
    if (!window.confirm(`Delete client ${c.name} (${c.clientCode})? They will lose access to the Slick app.`)) return;
    setBusyId(c.id);
    setError(null);
    try {
      await api.deleteClient(c.id);
      await onRefresh();
      flashNotice(`Removed client ${c.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete client.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateIssueStatus = async (issue: ClientIssueReport, status: ClientIssueStatus) => {
    setBusyId(issue.id);
    setError(null);
    try {
      const adminNote = issueDraftNotes[issue.id] ?? issue.adminNote ?? '';
      await api.updateClientIssue(issue.id, { status, adminNote });
      await onRefresh();
      flashNotice(`Issue marked as ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update issue.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteIssue = async (issue: ClientIssueReport) => {
    if (!window.confirm(`Delete issue "${issue.subject}" from ${issue.clientName}?`)) return;
    setBusyId(issue.id);
    try {
      await api.deleteClientIssue(issue.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete issue.');
    } finally {
      setBusyId(null);
    }
  };

  const endDatePreview = computeEndDate(startDate, Number(durationDays || 1));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-950 tracking-tight">Clients</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Register clients, assign vehicles with 360° videos (up to 250 MB), and track issue reports for the <span className="font-semibold text-slate-800">Slick</span> app.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/downloads/Slick.apk"
            download="Slick.apk"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-[#C8F23A] text-xs font-bold transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Download Slick APK
          </a>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#B8E628] text-slate-950 text-xs sm:text-sm font-bold shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            Register Client
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Clients</div>
          <div className="text-2xl font-extrabold text-slate-950 mt-1">{clients.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Vehicles Assigned</div>
          <div className="text-2xl font-extrabold text-[#4D7C0F] mt-1">{assignedVehiclesCount}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Initial Paid Total</div>
          <div className="text-2xl font-extrabold text-slate-950 mt-1">
            ₹{totalInitialPaid.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Open Issues</div>
          <div className={`text-2xl font-extrabold mt-1 ${openIssuesCount > 0 ? 'text-amber-600' : 'text-slate-950'}`}>
            {openIssuesCount}
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#BEF264] bg-[#ECFCCB] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#3F6212] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs sm:text-sm font-medium text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Sub-tabs & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => setSubTab('clients')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
              subTab === 'clients' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Clients ({clients.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('issues')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              subTab === 'issues' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Issue Reports
            {openIssuesCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold leading-none">
                {openIssuesCount}
              </span>
            )}
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={subTab === 'clients' ? 'Search code, name, email, vehicle...' : 'Search issues...'}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm outline-none focus:border-slate-400"
          />
        </div>
      </div>

      {/* CLIENTS LIST */}
      {subTab === 'clients' ? (
        filteredClients.length === 0 ? (
          <EmptyState
            icon={<UserPlus className="w-6 h-6 text-slate-400" />}
            title={clients.length === 0 ? 'No clients registered yet' : 'No matching clients'}
            description="Register a client directly with phone, Aadhaar, email ID, deposit & days required, then assign a vehicle and 360° video."
            actionLabel="+ Register First Client"
            onAction={openCreateModal}
          />
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {filteredClients.map((c) => {
              const isRevealed = Boolean(revealedAadhaar[c.id]);
              return (
                <div
                  key={c.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 hover:border-slate-300 transition-colors"
                >
                  {/* Top row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-2">
                        <h3 className="text-base font-extrabold text-slate-950 truncate">{c.name}</h3>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(c.clientCode);
                            setCopiedCode(c.id);
                            setTimeout(() => setCopiedCode(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#ECFCCB] border border-[#BEF264] text-[#3F6212] text-[11px] font-mono font-bold"
                          title="Copy Client Code"
                        >
                          {c.clientCode}
                          <Copy className="w-3 h-3" />
                          {copiedCode === c.id && <span className="text-[10px]">Copied</span>}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 truncate">
                          <Mail className="w-3.5 h-3.5 text-slate-400" />
                          {c.email}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          +91 {c.phone}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                        c.status === 'Active'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>

                  {/* Key Info Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Aadhaar</div>
                      <div className="mt-0.5 flex items-center justify-between gap-1">
                        <span className="text-xs font-mono font-semibold text-slate-800 truncate">
                          {formatAadhaar(c.aadhaarNumber, isRevealed)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedAadhaar((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                          }
                          className="text-slate-400 hover:text-slate-700 shrink-0"
                          title={isRevealed ? 'Hide Aadhaar' : 'Show Aadhaar'}
                        >
                          {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Deposit</div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">
                        {c.hasDeposit ? `₹${Number(c.depositAmountInr || 0).toLocaleString('en-IN')}` : 'Not Mentioned'}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#ECFCCB]/60 border border-[#BEF264]/60 p-2.5">
                      <div className="text-[10px] font-bold uppercase text-[#3F6212]">Initial Paid</div>
                      <div className="text-xs font-extrabold text-[#3F6212] mt-0.5">
                        ₹{Number(c.initialAmountPaidInr || 0).toLocaleString('en-IN')}
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Duration</div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">
                        {c.durationDays} days
                      </div>
                    </div>
                  </div>

                  {/* Assigned Vehicle & Battery */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <Bike className="w-4 h-4 text-[#4D7C0F]" />
                        <span>
                          {c.vehicleNumber ? (
                            <>
                              {c.vehicleNumber}
                              <span className="ml-1.5 text-[10px] font-semibold text-slate-500 uppercase">
                                ({c.vehicleMode === 'manual' ? 'Manual' : 'Fleet'})
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-500 font-medium">No vehicle assigned yet</span>
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <BatteryCharging className="w-3.5 h-3.5 text-slate-400" />
                          {c.batterySerial
                            ? `${c.batterySerial}${c.batteryRangeKm ? ` • ~${c.batteryRangeKm} km` : ''}`
                            : 'No battery assigned'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {c.startDate} → {c.endDate}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start sm:self-center">
                      {c.vehicle360VideoUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewVideoClient(c)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 text-[#C8F23A] text-xs font-bold"
                        >
                          <Film className="w-3.5 h-3.5" />
                          360° Video
                          {c.vehicle360VideoSizeBytes ? ` (${formatMb(c.vehicle360VideoSizeBytes)})` : ''}
                        </button>
                      )}
                      {c.vehicleNumber && (
                        <button
                          type="button"
                          onClick={() => openAssignModal(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold"
                          title="Edit assigned vehicle, battery, or 360° video"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => openAssignModal(c)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#B8E628] text-slate-950 text-xs font-bold"
                    >
                      <Bike className="w-3.5 h-3.5" />
                      {c.vehicleNumber ? 'Edit Vehicle / 360° Video' : 'Assign Vehicle'}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void handleDeleteClient(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : /* ISSUE REPORTS TAB */ filteredIssues.length === 0 ? (
        <EmptyState
          icon={<AlertCircle className="w-6 h-6 text-slate-400" />}
          title="No client issue reports yet"
          description="When clients report an issue from the Slick app's Profile page, it appears here immediately."
        />
      ) : (
        <div className="space-y-3">
          {filteredIssues.map((issue) => (
            <div key={issue.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                      {issue.category}
                    </span>
                    <span className="text-sm font-extrabold text-slate-950">{issue.subject}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap">{issue.description}</p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 mt-2">
                    <span className="font-semibold text-slate-700">
                      {issue.clientName} ({issue.clientCode})
                    </span>
                    <span>{issue.clientEmail}</span>
                    {issue.vehicleNumber && (
                      <span className="font-mono font-semibold text-slate-700">
                        {issue.vehicleNumber}
                      </span>
                    )}
                    <span>{new Date(issue.createdAt).toLocaleString('en-IN')}</span>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider self-start shrink-0 ${
                    issue.status === 'Resolved'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : issue.status === 'In Progress'
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  {issue.status}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={issueDraftNotes[issue.id] ?? issue.adminNote ?? ''}
                  onChange={(e) =>
                    setIssueDraftNotes((prev) => ({ ...prev, [issue.id]: e.target.value }))
                  }
                  placeholder="Optional admin reply/note visible in Slick app..."
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs outline-none focus:border-slate-400"
                />
                <div className="flex items-center gap-1.5">
                  {(['Open', 'In Progress', 'Resolved'] as ClientIssueStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busyId === issue.id}
                      onClick={() => void handleUpdateIssueStatus(issue, st)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                        issue.status === st
                          ? 'bg-slate-950 text-[#C8F23A] border-slate-950'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={busyId === issue.id}
                    onClick={() => void handleDeleteIssue(issue)}
                    className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                    title="Delete issue"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* REGISTER / EDIT CLIENT MODAL */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-950">
                  {editingClient ? 'Edit Client' : 'Register New Client'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  This registered email ID will unlock the <span className="font-semibold">Slick</span> mobile app via OTP.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveClient} className="p-5 space-y-4">
              {/* Auto-generated Client Code Banner */}
              <div className="rounded-xl bg-[#ECFCCB] border border-[#BEF264] px-4 py-3 flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#3F6212]">
                    Client Code
                  </div>
                  <div className="text-lg font-mono font-extrabold text-slate-950">{clientCode}</div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-white text-[10px] font-bold text-[#3F6212] border border-[#BEF264]">
                  Auto-generated
                </span>
              </div>

              {formError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <LabeledInput
                  label="Client Full Name *"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Karthik Raja"
                  required
                />
                <LabeledInput
                  label="Phone Number (+91) *"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit mobile number"
                  inputMode="numeric"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <LabeledInput
                  label="Registered Email ID * (Slick App Login)"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="client@example.com"
                  required
                />
                <LabeledInput
                  label="Aadhaar Card Number (12 digits) *"
                  value={aadhaarNumber}
                  onChange={(e) => setAadhaarNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  placeholder="123456789012"
                  inputMode="numeric"
                  required
                />
              </div>

              {/* Deposit Mentioned Toggle */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3 bg-slate-50/60">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">Deposit Mentioned?</div>
                    <div className="text-[11px] text-slate-500">
                      Choose whether a security deposit applies to this client.
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setHasDeposit(false)}
                      className={`px-3 py-1 rounded-md text-xs font-bold ${
                        !hasDeposit ? 'bg-slate-950 text-white' : 'text-slate-600'
                      }`}
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={() => setHasDeposit(true)}
                      className={`px-3 py-1 rounded-md text-xs font-bold ${
                        hasDeposit ? 'bg-[#C8F23A] text-slate-950' : 'text-slate-600'
                      }`}
                    >
                      Yes
                    </button>
                  </div>
                </div>
                {hasDeposit && (
                  <LabeledInput
                    label="Deposit Amount (₹)"
                    type="number"
                    min="0"
                    value={depositAmountInr}
                    onChange={(e) => setDepositAmountInr(e.target.value)}
                    placeholder="e.g. 5000"
                  />
                )}
              </div>

              {/* Initial Amount Paid + Days Required */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <LabeledInput
                  label="Initial Amount Paid (₹) *"
                  type="number"
                  min="0"
                  value={initialAmountPaidInr}
                  onChange={(e) => setInitialAmountPaidInr(e.target.value)}
                  placeholder="e.g. 2500"
                  required
                />
                <LabeledInput
                  label="Days Required *"
                  type="number"
                  min="1"
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  placeholder="e.g. 30"
                  required
                />
                <LabeledInput
                  label="Start Date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>

              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <IndianRupee className="w-3.5 h-3.5 text-[#4D7C0F]" />
                <span>
                  Valid until <strong className="text-slate-800">{endDatePreview || '—'}</strong> ({Math.max(1, Number(durationDays || 1))} days)
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Any pickup instructions or remarks..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs sm:text-sm outline-none focus:border-slate-400"
                />
              </div>

              {editingClient && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Assigned Vehicle
                    </div>
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {editingClient.vehicleNumber
                        ? `${editingClient.vehicleNumber}${editingClient.batterySerial ? ` • ${editingClient.batterySerial}` : ''}`
                        : 'No vehicle assigned'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingClient;
                      setFormOpen(false);
                      openAssignModal(target);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#C8F23A] hover:bg-[#B8E628] text-slate-950 text-xs font-bold shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {editingClient.vehicleNumber ? 'Edit Vehicle' : 'Assign Vehicle'}
                  </button>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingClient}
                  className="px-5 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#B8E628] text-slate-950 text-xs sm:text-sm font-bold disabled:opacity-60"
                >
                  {savingClient
                    ? 'Saving...'
                    : editingClient
                    ? 'Save Changes'
                    : 'Create Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ASSIGN VEHICLE + OPTIONAL BATTERY + 360° VIDEO (UP TO 250 MB) MODAL */}
      {assignClient && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-950">
                  {assignClient.vehicleNumber ? 'Edit Assigned Vehicle' : 'Assign Vehicle'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {assignClient.name} • <span className="font-mono font-bold text-[#3F6212]">{assignClient.clientCode}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignClient(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAssignment} className="p-5 space-y-4">
              {assignError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {assignError}
                </div>
              )}

              {/* Vehicle Number Selection: Dropdown OR Manual Entry */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Vehicle Number *
                  </label>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    <button
                      type="button"
                      onClick={() => setVehicleMode('dropdown')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold ${
                        vehicleMode === 'dropdown' ? 'bg-slate-950 text-[#C8F23A]' : 'text-slate-600'
                      }`}
                    >
                      Dropdown
                    </button>
                    <button
                      type="button"
                      onClick={() => setVehicleMode('manual')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold ${
                        vehicleMode === 'manual' ? 'bg-slate-950 text-[#C8F23A]' : 'text-slate-600'
                      }`}
                    >
                      Manual Entry
                    </button>
                  </div>
                </div>

                {vehicleMode === 'dropdown' ? (
                  <Select
                    value={selectedVehicleId}
                    onChange={(e) => setSelectedVehicleId(e.target.value)}
                  >
                    <option value="">-- Select Vehicle Number --</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.registrationNumber || v.slickVehicleId}
                        {v.model ? ` — ${v.brand || ''} ${v.model}` : ''}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    value={manualVehicleNumber}
                    onChange={(e) => setManualVehicleNumber(e.target.value.toUpperCase())}
                    placeholder="Enter vehicle number (e.g. KA 01 EV 1234)"
                  />
                )}
              </div>

              {/* Optional Battery Assignment */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">Battery (Optional)</div>
                    <div className="text-[11px] text-slate-500">
                      Assign a battery to display range inside the Slick app.
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {(['none', 'dropdown', 'manual'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setBatteryMode(mode)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold capitalize ${
                          batteryMode === mode ? 'bg-slate-950 text-[#C8F23A]' : 'text-slate-600'
                        }`}
                      >
                        {mode === 'dropdown' ? 'Fleet' : mode}
                      </button>
                    ))}
                  </div>
                </div>

                {batteryMode === 'dropdown' && (
                  <Select
                    value={selectedBatteryId}
                    onChange={(e) => setSelectedBatteryId(e.target.value)}
                  >
                    <option value="">-- Select Battery --</option>
                    {batteries.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.serialNumber || b.slickBatteryId}
                        {b.voltage || b.capacityAh ? ` (${b.voltage || ''} ${b.capacityAh || ''})` : ''}
                      </option>
                    ))}
                  </Select>
                )}

                {batteryMode === 'manual' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <LabeledInput
                      label="Battery Number / Serial"
                      value={manualBatterySerial}
                      onChange={(e) => setManualBatterySerial(e.target.value.toUpperCase())}
                      placeholder="e.g. SLK-BAT-0102"
                    />
                    <LabeledInput
                      label="Est. Range (km)"
                      type="number"
                      min="10"
                      value={manualBatteryRangeKm}
                      onChange={(e) => setManualBatteryRangeKm(e.target.value)}
                      placeholder="e.g. 80"
                    />
                    <LabeledInput
                      label="Voltage"
                      value={manualBatteryVoltage}
                      onChange={(e) => setManualBatteryVoltage(e.target.value)}
                      placeholder="60V"
                    />
                    <LabeledInput
                      label="Capacity"
                      value={manualBatteryCapacityAh}
                      onChange={(e) => setManualBatteryCapacityAh(e.target.value)}
                      placeholder="30Ah"
                    />
                  </div>
                )}
              </div>

              {/* 360° Vehicle Video Upload (Up to 250 MB) */}
              <div className="rounded-xl border-2 border-dashed border-[#BEF264] bg-[#ECFCCB]/40 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-slate-950 flex items-center gap-1.5">
                      <Video className="w-4 h-4 text-[#4D7C0F]" />
                      360° Vehicle Video (Up to 250 MB)
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Record or upload a full 360° walkthrough video of the vehicle. Maximum file size: <strong>250 MB</strong>.
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-[#BEF264] text-[10px] font-bold text-[#3F6212] shrink-0">
                    MAX 250 MB
                  </span>
                </div>

                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => void handleVideoSelected(e.target.files?.[0] || null)}
                />
                <input
                  ref={cameraVideoInputRef}
                  type="file"
                  accept="video/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => void handleVideoSelected(e.target.files?.[0] || null)}
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={videoUploading}
                    onClick={() => cameraVideoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-950 text-[#C8F23A] text-xs font-bold disabled:opacity-50"
                  >
                    <Video className="w-3.5 h-3.5" />
                    Record 360° Video
                  </button>
                  <button
                    type="button"
                    disabled={videoUploading}
                    onClick={() => videoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload Video File
                  </button>
                </div>

                {videoUploading && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#3F6212]">
                      <span>Uploading 360° video directly to storage...</span>
                      <span>{videoProgress}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-white overflow-hidden border border-[#BEF264]">
                      <div
                        className="h-full bg-[#84CC16] transition-all duration-200"
                        style={{ width: `${videoProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {videoUrl && !videoUploading && (
                  <div className="space-y-2">
                    <video
                      src={videoUrl}
                      controls
                      playsInline
                      className="w-full max-h-52 rounded-xl bg-black border border-slate-200"
                    />
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                      <span className="truncate font-medium">
                        {videoName || '360° Video'} {videoSizeBytes ? `(${formatMb(videoSizeBytes)})` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setVideoUrl('');
                          setVideoPath('');
                          setVideoName('');
                          setVideoSizeBytes(undefined);
                        }}
                        className="text-red-600 font-bold shrink-0 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div>
                  {assignClient.vehicleNumber && (
                    <button
                      type="button"
                      disabled={savingAssign || videoUploading}
                      onClick={() => void handleUnassignVehicle()}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-red-200 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Unassign Vehicle
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignClient(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingAssign || videoUploading}
                    className="px-5 py-2 rounded-xl bg-[#C8F23A] hover:bg-[#B8E628] text-slate-950 text-xs sm:text-sm font-bold disabled:opacity-60"
                  >
                    {savingAssign ? 'Saving...' : assignClient.vehicleNumber ? 'Save Changes' : 'Save'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIDEO PREVIEW MODAL */}
      {previewVideoClient?.vehicle360VideoUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewVideoClient(null)}
        >
          <div
            className="bg-slate-950 rounded-2xl border border-slate-800 w-full max-w-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 flex items-center justify-between border-b border-slate-800">
              <div className="text-white">
                <div className="text-sm font-bold">
                  {previewVideoClient.vehicleNumber || 'Vehicle'} — 360° Video
                </div>
                <div className="text-[11px] text-slate-400">
                  {previewVideoClient.name} ({previewVideoClient.clientCode})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideoClient(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <video
              src={previewVideoClient.vehicle360VideoUrl}
              controls
              autoPlay
              playsInline
              className="w-full max-h-[70vh] bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
