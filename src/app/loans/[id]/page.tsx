'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/api';
import {
  ArrowLeft, Phone, Mail, Calendar, DollarSign,
  Clock, AlertCircle, CheckCircle, User, Building,
  FileText, MessageSquare, PhoneCall, Download, Edit,
  Trash2, Eye, MessageCircle, Bell, Plus, FileWarning,
  Send, Printer, Loader2, X, AlertTriangle, Calendar as CalendarIcon, Car
} from 'lucide-react';
import Link from 'next/link';
import { usePermissions } from '@/context/permission-context';
import InstallmentBreakdownTable from '@/components/loans/InstallmentTable';
import CreateCallLogModal from '@/components/call_logs/CreateCallLogModal';
import AddPaymentReminderModal from '@/components/call_logs/AddPaymentReminderModal';
import SendSMSModal from '@/components/loans/SendSMSModal';
import CallOptionsModal from '@/components/telephony/CallOptionsModal';
import { CALL_LOGGED_EVENT } from '@/components/telephony/TelephonyProvider';
import type { CarInfo } from '@/types';

// ============ VEHICLE INFORMATION ============
// Renders every vehicle in main_loan.car_infos. Falls back to the loan-level
// registration_number / model for loans synced before car_infos existed.
function getLoanVehicles(mainLoan: LoanDetails['main_loan']): CarInfo[] {
  if (mainLoan.car_infos && mainLoan.car_infos.length > 0) return mainLoan.car_infos;
  if (mainLoan.registration_number || mainLoan.model) {
    return [{
      id: '',
      make: '',
      model: mainLoan.model || '',
      year: '',
      registration_number: mainLoan.registration_number || '',
      frame_number: '',
      engine_no: '',
      pin_num: '',
    }];
  }
  return [];
}

function VehicleField({ label, value, mono = false }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`font-medium text-gray-900 break-all ${mono ? 'font-mono text-sm' : ''}`}>
        {value && String(value).trim() ? value : <span className="text-gray-400">—</span>}
      </p>
    </div>
  );
}

function VehicleInfoCard({ mainLoan }: { mainLoan: LoanDetails['main_loan'] }) {
  const vehicles = getLoanVehicles(mainLoan);

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center">
            <Car className="h-5 w-5 text-gray-600 mr-2" />
            <h2 className="text-lg font-semibold text-gray-900">Vehicle Information</h2>
            {vehicles.length > 1 && (
              <span className="ml-2 px-2 py-0.5 text-xs font-medium rounded-full bg-gray-100 text-gray-700">
                {vehicles.length} vehicles
              </span>
            )}
          </div>
          {mainLoan.pin_num && (
            <span className="text-sm text-gray-600">
              PIN: <span className="font-mono font-medium text-gray-900">{mainLoan.pin_num}</span>
            </span>
          )}
        </div>

        {vehicles.length === 0 ? (
          <p className="text-sm text-gray-500">No vehicle information available for this loan.</p>
        ) : (
          <div className="space-y-3">
            {vehicles.map((car, index) => (
              <div
                key={car.id || car.registration_number || index}
                className="p-4 rounded-lg border border-gray-200 bg-gray-50"
              >
                <div className="flex flex-wrap items-center gap-3 mb-3">
                  {/* Number-plate style registration */}
                  <span className="px-3 py-1 rounded border-2 border-gray-800 bg-yellow-300 font-mono font-bold tracking-wider text-gray-900">
                    {car.registration_number || 'NO REG'}
                  </span>
                  <span className="font-semibold text-gray-900">
                    {[car.make, car.model].filter(Boolean).join(' ') || 'Unknown vehicle'}
                  </span>
                  {car.year && <span className="text-sm text-gray-500">({car.year})</span>}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
                  <VehicleField label="Make" value={car.make} />
                  <VehicleField label="Model" value={car.model} />
                  <VehicleField label="Year" value={car.year} />
                  <VehicleField label="Registration No." value={car.registration_number} mono />
                  <VehicleField label="Frame / Chassis No." value={car.frame_number} mono />
                  <VehicleField label="Engine No." value={car.engine_no} mono />
                  {car.pin_num && <VehicleField label="Vehicle PIN" value={car.pin_num} mono />}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export interface LoanDetails {
  main_loan: {
    id: string;
    loan_id: string;
    customer_name: string;
    phone_number: string;
    // Vehicle information -- registration_number/model are the primary (first)
    // car; car_infos holds every vehicle from BC carInfos.
    registration_number?: string | null;
    pin_num?: string | null;
    model?: string | null;
    car_infos?: CarInfo[];
    total_amount: number;
    total_paid: number;
    apply_amount: number;
    total_outstanding: number;
    status: number;
    status_text: string;
    due_date: string;
    is_overdue: boolean;
    current_assigned_officer: number | null;
    this_month_active_installment: number;
    created_at: string;
    last_sync_at: string;
    pr_bucket: string | null;
    loan_percentaged_target: number | null;
    loan_commission: number | null;
  };
  installments: Installment[];
  assignments: any[];
  sms_logs: {
    total_count: number;
    recent_logs: SMSLog[];
  };
  call_logs: {
    total_count: number;
    recent_logs: CallLog[];
  };
  installment_count: number;
  total_installments: number;
  outstanding_installments: number;
  current_month_installment: CurrentMonthInstallment | null;
}

interface Installment {
  id: string;
  installment_id: number;
  plan_type: string;
  // NOTE: total_amount/repaid/balance/cumulative_balance and every *_due /
  // *_paid breakdown field are Decimal fields on the backend. This endpoint
  // (/loan-processor/loan-details/{id}/) builds its `installments` list via
  // Django's `.values(...)` rather than a DRF serializer, but DRF's Response
  // JSON encoder still serializes Decimal as a quoted STRING (e.g.
  // "26613.00"), not a JSON number -- same as /api/collections/installments/.
  // Keep these as `string` and parse with parseFloat before doing arithmetic.
  total_amount: string;
  repaid: string;
  balance: string;
  due_date: string;
  status: number;
  is_overdue: boolean;
  days_until_due: number;
  is_current_month: boolean;
  paid_off: boolean;
  cumulative_balance: string;
  // Detailed breakdown fields (from backend)
  principal_due?: string;
  principal_paid?: string;
  interest_due?: string;
  interest_paid?: string;
  penalty_due?: string;
  penalty_paid?: string;
  tracking_fees_due?: string;
  tracking_fees_paid?: string;
  loan_maintenance_fee_due?: string;
  loan_maintenance_fee_paid?: string;
  other_charges_due?: string;
  other_charges_paid?: string;
  early_settlement_interest_due?: string;
  early_settlement_interest_paid?: string;
  // CBK PR bucket categorization / commission fields.
  // Only percentaged_target_updated_at / commission_baseline_at are
  // nullable on the backend model (DateTimeField(null=True)); the rest are
  // non-nullable with default=0, so they're never null -- match InstallmentTable.tsx's
  // Installment interface exactly here to avoid a prop-type mismatch.
  actual_installment_due_days: number;
  pr_bucket: string | null;
  pr_bucket_team: string | null;
  percentaged_target: string;
  percentaged_target_updated_at: string | null;
  installment_commission: string;
  commission_baseline_repaid: string;
  commission_baseline_at: string | null;
}

interface SMSLog {
  id: string;
  phone_number: string;
  message: string;
  status: string;
  sent_at: string;
  created_at: string;
  error_message?: string;
  template__template_name?: string;
  campaign__campaign_name?: string;
}

interface CallLog {
  id: string;
  call_time: string;
  duration_seconds: number;
  outcome: string;
  outcome_display: string;
  notes?: string;
  officer_name: string;
  follow_up_required: boolean;
  follow_up_date: string | null;
  created_at: string;
}

interface CurrentMonthInstallment {
  has_active: boolean;
  installment_id: number;
  plan_type: string;
  due_date: string;
  total_amount: number;
  repaid: number;
  balance: number;
  is_overdue: boolean;
  days_until_due: number;
  assigned_officer: number | null;
  paid_off: boolean;
  cumulative_balance: number;
  id?: string;
  // CBK PR bucket categorization / commission fields. This object is built by
  // MainLoan.get_active_installment_details(), which always calls float() on
  // these (never None) except the two DateTimeFields below, which are
  // genuinely nullable on the model.
  actual_installment_due_days: number;
  pr_bucket: string | null;
  pr_bucket_team: string | null;
  percentaged_target: number;
  percentaged_target_updated_at: string | null;
  installment_commission: number;
  commission_baseline_repaid: number;
  commission_baseline_at: string | null;
}

interface CallLogsResponse {
  loan_id: string;
  customer_name: string;
  total_calls: number;
  calls: CallLog[];
}

interface DemandLetterData {
  success: boolean;
  message: string;
  document_id: string;
  verification_code: string;
  loan_id: string;
  reference: string;
  amount_due: number;
  customer_name: string;
  generated_at: string;
  pdf_url: string;
  preview_html: string;
  email_sent: boolean;
  edit_url: string;
  letter_data: {
    loan_id: string;
    reference: string;
    customer: {
      name: string;
      id_number: string;
      address_line1: string;
      address_line2: string;
      phone: string;
      email: string;
      store_name: string;
      city_name: string;
    };
    loan_info: {
      amount_due: number;
      principal_amount: number;
      loan_date: string;
      loan_term_months: number;
      monthly_installment: number;
      payment_due_day: string;
      first_payment_due_date: string;
      has_current_month: any;
      total_outstanding: number;
      total_paid: number;
      interest_rate: number;
      manual_due_dates?: string[];
    };
    assigned_officer: string;
    generated_at: string;
  };
}

export default function LoanDetailsPage() {
  const params = useParams();
  const loanId = params.id as string;
  const { hasAccess } = usePermissions();
  const router = useRouter();

  const [loanDetails, setLoanDetails] = useState<LoanDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'installments' | 'calls' | 'sms' | 'assignments'>('installments');
  const [isCreateCallModalOpen, setIsCreateCallModalOpen] = useState(false);
  // "Call Log" chooser: dial via TelVoIP, or record a call log only
  const [isCallOptionsOpen, setIsCallOptionsOpen] = useState(false);
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [callLogsData, setCallLogsData] = useState<CallLogsResponse | null>(null);
  const [selectedInstallment, setSelectedInstallment] = useState<Installment | null>(null);
  const [isSendSMSModalOpen, setIsSendSMSModalOpen] = useState(false);

  // Demand letter states
  const [isDemandLetterModalOpen, setIsDemandLetterModalOpen] = useState(false);
  const [isEditDemandLetterModalOpen, setIsEditDemandLetterModalOpen] = useState(false);
  const [demandLetterData, setDemandLetterData] = useState<DemandLetterData | null>(null);
  const [isGeneratingDemandLetter, setIsGeneratingDemandLetter] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isDownloadingPDF, setIsDownloadingPDF] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  // Updated editFormData with new loan fields
  const [editFormData, setEditFormData] = useState({
    customer_name: '',
    id_number: '',
    address_line1: '',
    address_line2: '',
    phone: '',
    email: '',
    amount_due: 0,
    reference: '',
    manual_due_dates: [] as string[],
    // NEW FIELDS - Editable Loan Information
    principal_amount: 0,
    loan_date: '',
    loan_term_months: 0,
    monthly_installment: 0,
  });
  const [newDueDate, setNewDueDate] = useState('');

  useEffect(() => {
    if (loanId) {
      fetchLoanDetails();
    }
  }, [loanId]);

  useEffect(() => {
    if (loanDetails && activeTab === 'calls') {
      fetchCallLogsForLoan();
    }
  }, [loanDetails, activeTab]);

  const fetchLoanDetails = async () => {
    setIsLoading(true);
    try {
      const client = apiClient.getClient();
      const response = await client.get(`/loan-processor/loan-details/${loanId}/`);
      setLoanDetails(response.data);
    } catch (error) {
      console.error('Error fetching loan details:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchCallLogsForLoan = async () => {
    if (!loanDetails?.main_loan.loan_id) return;
    try {
      const client = apiClient.getClient();
      const response = await client.get(`/call-logs/for_loan/?loan_id=${loanDetails.main_loan.loan_id}`);
      setCallLogsData(response.data);
    } catch (error) {
      console.error('Error fetching call logs for loan:', error);
    }
  };

  const handleViewInstallment = (installmentId: number) => {
    const installment = loanDetails?.installments.find(inst => inst.installment_id === installmentId);
    if (installment?.id) {
      router.push(`/installments/${installment.id}`);
    }
  };

  const handleViewCallLog = (callId: string) => {
    if (hasAccess('view_calllog')) {
      router.push(`/call_logs/${callId}`);
    }
  };

  const handleLogCall = () => {
    setIsCallOptionsOpen(true);
  };

  const handleCallLogSuccess = () => {
    fetchLoanDetails();
    if (activeTab === 'calls') {
      fetchCallLogsForLoan();
    }
  };

  const handleSMSSent = () => {
    fetchLoanDetails();
  };

  // A call placed from the dialer was logged (the wrap-up popup lives in the global
  // TelephonyProvider) -- refresh this page if it was for this loan.
  useEffect(() => {
    const onCallLogged = (e: Event) => {
      const loggedLoanId = (e as CustomEvent<{ loanId?: string }>).detail?.loanId;
      if (loggedLoanId && loggedLoanId === loanDetails?.main_loan.loan_id) {
        handleCallLogSuccess();
      }
    };
    window.addEventListener(CALL_LOGGED_EVENT, onCallLogged);
    return () => window.removeEventListener(CALL_LOGGED_EVENT, onCallLogged);
  });

  // Due date handlers
  const handleAddDueDate = () => {
    if (newDueDate && !editFormData.manual_due_dates.includes(newDueDate)) {
      setEditFormData({
        ...editFormData,
        manual_due_dates: [...editFormData.manual_due_dates, newDueDate]
      });
      setNewDueDate('');
    }
  };

  const handleRemoveDueDate = (dateToRemove: string) => {
    setEditFormData({
      ...editFormData,
      manual_due_dates: editFormData.manual_due_dates.filter(date => date !== dateToRemove)
    });
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddDueDate();
    }
  };

  // Demand Letter Handlers
  const handleGenerateDemandLetter = async (sendEmail: boolean = false) => {
    setIsGeneratingDemandLetter(true);
    setShowDropdown(false);
    try {
      const client = apiClient.getClient();
      const response = await client.post('/loan-processor/generate-demand-letter/', {
        loan_id: loanId,
        preview: false,
        send_email: sendEmail
      });

      setDemandLetterData(response.data);
      setIsDemandLetterModalOpen(true);

      if (sendEmail && response.data.email_sent) {
        alert('Demand letter generated and sent to customer email!');
      } else if (sendEmail && !response.data.email_sent) {
        alert('Demand letter generated but email could not be sent. Customer may not have an email address.');
      }
    } catch (error: any) {
      console.error('Error generating demand letter:', error);
      alert(error.response?.data?.error || 'Failed to generate demand letter');
    } finally {
      setIsGeneratingDemandLetter(false);
    }
  };

  const handlePreviewDemandLetter = async () => {
    setIsGeneratingDemandLetter(true);
    setShowDropdown(false);
    try {
      const client = apiClient.getClient();
      const response = await client.post('/loan-processor/preview-demand-letter/', {
        loan_id: loanId
      });

      // Open preview in new window with the HTML
      const previewWindow = window.open();
      if (previewWindow) {
        previewWindow.document.write(response.data.preview_html);
        previewWindow.document.close();
      }
    } catch (error: any) {
      console.error('Error previewing demand letter:', error);
      alert(error.response?.data?.error || 'Failed to preview demand letter');
    } finally {
      setIsGeneratingDemandLetter(false);
    }
  };

  const handleDownloadPDF = async () => {
    if (!demandLetterData?.document_id) {
      alert('Document ID not available. Please regenerate the demand letter.');
      return;
    }

    setIsDownloadingPDF(true);
    setShowDropdown(false);

    try {
      const client = apiClient.getClient();
      const pdfUrl = `/loan-processor/serve-pdf/${loanId}/${demandLetterData.document_id}/`;

      console.log('Downloading PDF from:', pdfUrl);

      const response = await client.get(pdfUrl, {
        responseType: 'blob'
      });

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `demand_letter_${demandLetterData.reference || 'document'}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

    } catch (error: any) {
      console.error('Error downloading PDF:', error);

      if (error.response?.status === 401) {
        alert('Authentication failed. Please log in again.');
      } else if (error.response?.status === 404) {
        alert('Document not found. Please regenerate the demand letter.');
      } else if (error.response?.data instanceof Blob) {
        const text = await error.response.data.text();
        try {
          const errorData = JSON.parse(text);
          alert(errorData.error || 'Failed to download PDF');
        } catch {
          alert('Failed to download PDF. Please try again.');
        }
      } else {
        alert(error.response?.data?.error || 'Failed to download PDF. Please try again.');
      }
    } finally {
      setIsDownloadingPDF(false);
    }
  };

  // Updated openEditModal with new fields
  const openEditModal = () => {
    if (demandLetterData) {
      setEditFormData({
        customer_name: demandLetterData.letter_data.customer.name,
        id_number: demandLetterData.letter_data.customer.id_number,
        address_line1: demandLetterData.letter_data.customer.address_line1,
        address_line2: demandLetterData.letter_data.customer.address_line2,
        phone: demandLetterData.letter_data.customer.phone,
        email: demandLetterData.letter_data.customer.email,
        amount_due: demandLetterData.letter_data.loan_info.amount_due,
        reference: demandLetterData.letter_data.reference,
        manual_due_dates: demandLetterData.letter_data.loan_info.manual_due_dates || [],
        // NEW FIELDS - Populate from existing data
        principal_amount: demandLetterData.letter_data.loan_info.principal_amount || 0,
        loan_date: demandLetterData.letter_data.loan_info.loan_date || '',
        loan_term_months: demandLetterData.letter_data.loan_info.loan_term_months || 0,
        monthly_installment: demandLetterData.letter_data.loan_info.monthly_installment || 0,
      });
      setIsEditDemandLetterModalOpen(true);
    }
  };

  // Updated handleEditDemandLetter with validation for new fields
  const handleEditDemandLetter = async () => {
    // Validate required fields
    if (!editFormData.customer_name) {
      alert('Customer name is required');
      return;
    }
    if (!editFormData.phone) {
      alert('Phone number is required');
      return;
    }

    // NEW: Validate loan fields
    if (!editFormData.principal_amount || editFormData.principal_amount <= 0) {
      alert('Principal amount must be greater than 0');
      return;
    }
    if (!editFormData.loan_date) {
      alert('Loan date is required');
      return;
    }
    if (!editFormData.loan_term_months || editFormData.loan_term_months <= 0) {
      alert('Loan term must be greater than 0');
      return;
    }
    if (!editFormData.monthly_installment || editFormData.monthly_installment <= 0) {
      alert('Monthly installment must be greater than 0');
      return;
    }

    setIsGeneratingDemandLetter(true);
    try {
      const client = apiClient.getClient();
      const response = await client.post(`/loan-processor/edit-demand-letter/${loanId}/`, editFormData);

      // Update the demand letter data with the new regenerated version
      setDemandLetterData({
        ...demandLetterData!,
        preview_html: response.data.preview_html,
        document_id: response.data.document_id,
        verification_code: response.data.verification_code,
        pdf_url: response.data.pdf_url,
        letter_data: response.data.letter_data,
        amount_due: response.data.amount_due,
        reference: response.data.reference,
        customer_name: response.data.customer_name,
        generated_at: response.data.generated_at,
        message: response.data.message
      });

      // Show appropriate message based on email change
      if (response.data.email_changed) {
        alert(
          `✅ Demand letter updated and regenerated successfully!\n\n` +
          `📧 Email address was changed from ${response.data.old_email || 'Not set'} to ${response.data.new_email || 'Not set'}.\n\n` +
          `⚠️ Future emails will be sent to the new address only. The old email will NOT receive any copies.`
        );
      } else {
        alert('✅ Demand letter updated and regenerated successfully! A new document has been created.');
      }

      setIsEditDemandLetterModalOpen(false);

    } catch (error: any) {
      console.error('Error editing demand letter:', error);
      const errorMessage = error.response?.data?.error || 'Failed to edit demand letter';
      alert(`❌ Error: ${errorMessage}`);
    } finally {
      setIsGeneratingDemandLetter(false);
    }
  };

  const handleSendDemandLetterEmail = async () => {
    setIsSendingEmail(true);
    try {
      const client = apiClient.getClient();
      const response = await client.post('/loan-processor/send-demand-letter-email/', {
        loan_id: loanId,
        cc: []
      });

      if (response.data.success) {
        alert(`Demand letter sent successfully to ${response.data.recipient}!`);
      } else {
        alert('Failed to send email. Please check email address.');
      }
    } catch (error: any) {
      console.error('Error sending demand letter email:', error);
      if (error.response?.data?.error?.includes('No email address')) {
        alert('No email address available. Please edit the demand letter to add an email address first.');
      } else {
        alert(error.response?.data?.error || 'Failed to send email');
      }
    } finally {
      setIsSendingEmail(false);
    }
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const getOutcomeColor = (outcome: string) => {
    switch (outcome) {
      case 'promise':
      case 'full':
        return 'bg-green-100 text-green-800';
      case 'partial':
        return 'bg-blue-100 text-blue-800';
      case 'contacted':
        return 'bg-purple-100 text-purple-800';
      case 'no_answer':
      case 'busy':
        return 'bg-gray-100 text-gray-800';
      case 'wrong_number':
      case 'disconnected':
      case 'switched_off':
        return 'bg-red-100 text-red-800';
      case 'callback':
        return 'bg-yellow-100 text-yellow-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="text-lg text-gray-600">Loading loan details...</div>
      </div>
    );
  }

  if (!loanDetails) {
    return (
      <div className="text-center py-12">
        <AlertCircle className="mx-auto h-12 w-12 text-red-500" />
        <h3 className="mt-2 text-lg font-medium text-gray-900">Loan not found</h3>
        <p className="mt-1 text-sm text-gray-500">The loan you're looking for doesn't exist or you don't have access.</p>
        <Link href="/loans">
          <Button className="mt-4">Back to Loans</Button>
        </Link>
      </div>
    );
  }

  const { main_loan, installments, sms_logs, assignments, current_month_installment } = loanDetails;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <Link href="/loans">
            <Button variant="ghost" size="sm">
              <ArrowLeft size={16} className="mr-2" />
              Back
            </Button>
          </Link>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Loan Details</h1>
            <p className="text-gray-600">Loan ID: {main_loan.loan_id}</p>
          </div>
        </div>
        <div className="flex space-x-3">
          {/* Demand Letter Button with Dropdown */}
          {hasAccess('can_generate_demand_letter') && (
            <div className="relative">
              <div className="flex">
                <Button
                  className="bg-red-600 hover:bg-red-700 rounded-r-none"
                  onClick={() => handleGenerateDemandLetter(false)}
                  disabled={isGeneratingDemandLetter}
                >
                  {isGeneratingDemandLetter ? (
                    <Loader2 size={16} className="mr-2 animate-spin" />
                  ) : (
                    <FileWarning size={16} className="mr-2" />
                  )}
                  Demand Letter
                </Button>

                <button
                  onClick={() => setShowDropdown(!showDropdown)}
                  className="px-2 bg-red-700 rounded-r-md hover:bg-red-800 focus:outline-none"
                  disabled={isGeneratingDemandLetter}
                >
                  <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              </div>

              {/* Dropdown menu */}
              {showDropdown && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setShowDropdown(false)}
                  />
                  <div className="absolute right-0 mt-2 w-56 bg-white rounded-md shadow-lg z-20 border">
                    <div className="py-1">
                      <button
                        onClick={handlePreviewDemandLetter}
                        className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                      >
                        <Eye size={14} className="inline mr-2" />
                        Preview Only
                      </button>
                      <button
                        onClick={() => handleGenerateDemandLetter(true)}
                        className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                      >
                        <Send size={14} className="inline mr-2" />
                        Generate & Send Email
                      </button>
                      {demandLetterData && (
                        <>
                          <hr className="my-1" />
                          <button
                            onClick={openEditModal}
                            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                          >
                            <Edit size={14} className="inline mr-2" />
                            Edit & Regenerate
                          </button>
                          <button
                            onClick={handleDownloadPDF}
                            disabled={isDownloadingPDF}
                            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {isDownloadingPDF ? (
                              <Loader2 size={14} className="inline mr-2 animate-spin" />
                            ) : (
                              <Download size={14} className="inline mr-2" />
                            )}
                            Download PDF
                          </button>
                          <button
                            onClick={handleSendDemandLetterEmail}
                            disabled={isSendingEmail}
                            className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                          >
                            {isSendingEmail ? (
                              <Loader2 size={14} className="inline mr-2 animate-spin" />
                            ) : (
                              <Mail size={14} className="inline mr-2" />
                            )}
                            Resend Email
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Export button */}
          {hasAccess('can_export_loans') && (
            <Button variant="outline" onClick={() => window.print()}>
              <Download size={16} className="mr-2" />
              Export
            </Button>
          )}

          {/* Log Call button */}
          {hasAccess('add_calllog') && (
            <Button
              className="bg-blue-600 hover:bg-blue-700"
              onClick={handleLogCall}
            >
              <PhoneCall size={16} className="mr-2" />
              Log Call
            </Button>
          )}
        </div>
      </div>

      {/* Loan Summary Card */}
      <Card>
        <CardContent className="pt-6">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
            <div className="col-span-2">
              <p className="text-sm text-gray-600">Customer</p>
              <p className="text-lg font-semibold">{main_loan.customer_name}</p>
              <div className="flex items-center mt-1 text-sm">
                <Phone size={14} className="mr-1 text-gray-400" />
                <span>{main_loan.phone_number}</span>
              </div>
              {main_loan.registration_number && (
                <div className="flex items-center mt-1 text-sm">
                  <Car size={14} className="mr-1 text-gray-400" />
                  <span className="font-mono">{main_loan.registration_number}</span>
                  {main_loan.model && <span className="ml-1 text-gray-500">· {main_loan.model}</span>}
                </div>
              )}
              {main_loan.current_assigned_officer && (
                <div className="flex items-center mt-1 text-sm">
                  <User size={14} className="mr-1 text-gray-400" />
                  <span>Assigned to Officer #{main_loan.current_assigned_officer}</span>
                </div>
              )}
            </div>

            <div>
              <p className="text-sm text-gray-600">Loan Amount</p>
              <p className="text-lg font-semibold">KSh {main_loan.apply_amount.toLocaleString()}</p>
              <p className="text-sm text-gray-500">
                Paid: KSh {main_loan.total_paid.toLocaleString()}
              </p>
            </div>

            <div>
              <p className="text-sm text-gray-600">Outstanding</p>
              <p className={`text-lg font-semibold ${main_loan.total_outstanding > 0 ? 'text-red-600' : 'text-green-600'}`}>
                KSh {main_loan.total_outstanding.toLocaleString()}
              </p>
            </div>

            <div>
              <p className="text-sm text-gray-600">Due Date</p>
              <p className="text-lg font-semibold">
                {new Date(main_loan.due_date).toLocaleDateString()}
              </p>
              <div className="flex items-center mt-1">
                {main_loan.is_overdue ? (
                  <span className="text-xs text-red-600 flex items-center">
                    <AlertCircle size={12} className="mr-1" />
                    Overdue
                  </span>
                ) : (
                  <span className="text-xs text-green-600 flex items-center">
                    <CheckCircle size={12} className="mr-1" />
                    Current
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* PR Bucket / Target / Commission Summary */}
          {(main_loan.pr_bucket || main_loan.loan_percentaged_target !== null || main_loan.loan_commission !== null) && (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-gray-100">
              <div>
                <p className="text-sm text-gray-600">PR Bucket</p>
                <p className="text-lg font-semibold">
                  {main_loan.pr_bucket ? main_loan.pr_bucket.replace(/_/g, ' ') : 'Not categorized'}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600">Percentaged Target</p>
                <p className="text-lg font-semibold">
                  KSh {(main_loan.loan_percentaged_target ?? 0).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600">Commission</p>
                <p className="text-lg font-semibold text-green-700">
                  KSh {(main_loan.loan_commission ?? 0).toLocaleString()}
                </p>
              </div>
            </div>
          )}

          {/* Quick Actions */}
          <div className="mt-4 flex flex-wrap gap-2">
            {hasAccess('add_smslog') && (
              <Button
                variant="outline"
                onClick={() => setIsSendSMSModalOpen(true)}
              >
                <MessageSquare size={16} className="mr-2" />
                Send SMS
              </Button>
            )}
            {hasAccess('add_calllog') && (
              <Button size="sm" variant="outline" onClick={handleLogCall}>
                <PhoneCall size={14} className="mr-2" />
                Log Call
              </Button>
            )}
            {hasAccess('can_view_all_call_logs') && (
              <Link href={`/call_logs?loan_id=${main_loan.loan_id}`}>
                <Button size="sm" variant="outline">
                  <MessageCircle size={14} className="mr-2" />
                  View All Calls
                </Button>
              </Link>
            )}
          </div>

          {/* Current Month Installment Highlight */}
          {current_month_installment && current_month_installment.has_active && (
            <div className="mt-4 p-4 bg-blue-50 rounded-lg border border-blue-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center">
                  <Calendar className="h-5 w-5 text-blue-600 mr-2" />
                  <span className="font-medium text-blue-900">Current Month Installment</span>
                </div>
                <div className="flex space-x-2">
                  {hasAccess('view_installment') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleViewInstallment(current_month_installment.installment_id)}
                    >
                      View Details
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-3">
                <div>
                  <p className="text-xs text-gray-600">Installment #{current_month_installment.installment_id}</p>
                  <p className="font-medium">Due: {new Date(current_month_installment.due_date).toLocaleDateString()}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-600">Amount Due</p>
                  <p className="font-medium">KSh {current_month_installment.total_amount.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-600">Balance</p>
                  <p className="font-medium text-red-600">KSh {current_month_installment.balance.toLocaleString()}</p>
                </div>
                     <div>
                  <p className="text-xs text-gray-600">Cumulative Balance</p>
                  {/* FRONTEND-ONLY display floor: cumulative_balance can go negative
                      on an overpayment -- there's nothing outstanding at that point,
                      so show KSh 0 rather than a confusing negative balance. */}
                  <p className="font-medium text-orange-600">
                    KSh {Math.max(0, current_month_installment.cumulative_balance).toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-600">Status</p>
                  {/* FRONTEND-ONLY override: once cumulative_balance is 0 or negative
                      (fully paid, or overpaid), always show "Paid" regardless of the
                      server's is_overdue flag, which can lag a same-day payment.
                      Mirrors the same rule applied to the installment table below. */}
                  {current_month_installment.cumulative_balance <= 0 ? (
                    <p className="font-medium text-green-600">Paid</p>
                  ) : (
                    <p className={`font-medium ${current_month_installment.is_overdue ? 'text-red-600' : 'text-green-600'}`}>
                      {current_month_installment.is_overdue ? 'Overdue' : 'Current'}
                    </p>
                  )}
                </div>
              </div>
              {/* {(current_month_installment.pr_bucket || current_month_installment.installment_commission !== null) && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3 pt-3 border-t border-blue-100">
                  <div>
                    <p className="text-xs text-gray-600">PR Bucket</p>
                    <p className="font-medium">
                      {current_month_installment.pr_bucket ? current_month_installment.pr_bucket.replace(/_/g, ' ') : 'Not categorized'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600">Percentaged Target</p>
                    <p className="font-medium">
                      KSh {(current_month_installment.percentaged_target ?? 0).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-600">Commission (this month)</p>
                    <p className="font-medium text-green-700">
                      KSh {(current_month_installment.installment_commission ?? 0).toLocaleString()}
                    </p>
                  </div>
                </div>
              )} */}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Vehicle Information (BC carInfos) */}
      <VehicleInfoCard mainLoan={main_loan} />

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex space-x-8">
          <button
            onClick={() => setActiveTab('installments')}
            className={`py-2 px-1 border-b-2 font-medium text-sm ${
              activeTab === 'installments'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            Installments ({installments.length})
          </button>
          <button
            onClick={() => setActiveTab('calls')}
            className={`py-2 px-1 border-b-2 font-medium text-sm ${
              activeTab === 'calls'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            Call Logs ({callLogsData?.total_calls || 0})
          </button>
          <button
            onClick={() => setActiveTab('sms')}
            className={`py-2 px-1 border-b-2 font-medium text-sm ${
              activeTab === 'sms'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            SMS Logs ({sms_logs.total_count})
          </button>
          <button
            onClick={() => setActiveTab('assignments')}
            className={`py-2 px-1 border-b-2 font-medium text-sm ${
              activeTab === 'assignments'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            Assignment History ({assignments.length})
          </button>
        </nav>
      </div>

      {/* Tab Content */}
      <Card>
        <CardContent className="pt-6">
          {activeTab === 'installments' && (
            <div>
              <h3 className="text-lg font-medium mb-4">Installment Schedule</h3>
              <InstallmentBreakdownTable
                installments={installments}
                onViewDetails={handleViewInstallment}
                currentMonthInstallmentId={current_month_installment?.installment_id}
              />
            </div>
          )}

          {activeTab === 'calls' && (
            <div>
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-medium">Call Logs</h3>
                <div className="flex space-x-2">
                  <Button size="sm" variant="outline" onClick={fetchCallLogsForLoan}>
                    <Clock size={14} className="mr-2" />
                    Refresh
                  </Button>
                  {hasAccess('add_calllog') && (
                    <Button size="sm" onClick={handleLogCall}>
                      <PhoneCall size={14} className="mr-2" />
                      Log New Call
                    </Button>
                  )}
                </div>
              </div>

              {(callLogsData?.calls.length || 0) === 0 ? (
                <div className="text-center py-12">
                  <PhoneCall className="mx-auto h-12 w-12 text-gray-400" />
                  <h3 className="mt-2 text-sm font-medium text-gray-900">No calls logged</h3>
                  <p className="mt-1 text-sm text-gray-500">Get started by logging your first call for this loan.</p>
                  {hasAccess('add_calllog') && (
                    <div className="mt-6">
                      <Button onClick={handleLogCall}>
                        <PhoneCall size={16} className="mr-2" />
                        Log Call
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {(callLogsData?.calls || []).map((call) => (
                    <div
                      key={call.id}
                      className="border rounded-lg p-4 hover:shadow-md transition-shadow cursor-pointer"
                      onClick={() => handleViewCallLog(call.id)}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center space-x-2 mb-2">
                            <span className="text-sm font-medium text-gray-900">
                              {new Date(call.call_time).toLocaleString()}
                            </span>
                            <span className={`px-2 py-0.5 text-xs rounded-full ${getOutcomeColor(call.outcome)}`}>
                              {call.outcome_display || call.outcome}
                            </span>
                            {call.follow_up_required && (
                              <span className="px-2 py-0.5 text-xs rounded-full bg-yellow-100 text-yellow-800">
                                Follow-up {call.follow_up_date ? new Date(call.follow_up_date).toLocaleDateString() : 'Required'}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-3 gap-4 text-sm">
                            <div>
                              <span className="text-gray-500">Officer:</span>
                              <p className="font-medium">{call.officer_name}</p>
                            </div>
                            <div>
                              <span className="text-gray-500">Duration:</span>
                              <p className="font-medium">{formatDuration(call.duration_seconds)}</p>
                            </div>
                            <div>
                              <span className="text-gray-500">Time:</span>
                              <p className="font-medium">{new Date(call.call_time).toLocaleTimeString()}</p>
                            </div>
                          </div>

                          {call.notes && (
                            <p className="mt-2 text-sm text-gray-600 line-clamp-2">{call.notes}</p>
                          )}
                        </div>
                        {hasAccess('view_calllog') && (
                          <Button variant="ghost" size="sm" className="ml-4">
                            <Eye size={16} />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'sms' && (
            <div>
              <h3 className="text-lg font-medium mb-4">SMS Logs</h3>
              {sms_logs.recent_logs.length === 0 ? (
                <div className="text-center py-12">
                  <MessageSquare className="mx-auto h-12 w-12 text-gray-400" />
                  <h3 className="mt-2 text-sm font-medium text-gray-900">No SMS logs found</h3>
                  <p className="mt-1 text-sm text-gray-500">SMS messages sent to this customer will appear here.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {sms_logs.recent_logs.map((sms) => (
                    <div key={sms.id} className="border rounded-lg p-4">
                      <div className="flex justify-between mb-2">
                        <div>
                          <span className="text-sm font-medium">
                            {new Date(sms.sent_at).toLocaleString()}
                          </span>
                          {sms.template__template_name && (
                            <span className="ml-2 text-xs text-gray-500">
                              Template: {sms.template__template_name}
                            </span>
                          )}
                        </div>
                        <span className={`px-2 py-1 text-xs rounded-full ${
                          sms.status === 'SUCCESS' ? 'bg-green-100 text-green-800' :
                          sms.status === 'FAILED' ? 'bg-red-100 text-red-800' :
                          'bg-yellow-100 text-yellow-800'
                        }`}>
                          {sms.status}
                        </span>
                      </div>
                      <p className="text-sm bg-gray-50 p-3 rounded">{sms.message}</p>
                      {sms.error_message && (
                        <p className="text-xs text-red-600 mt-2">{sms.error_message}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'assignments' && (
            <div>
              <h3 className="text-lg font-medium mb-4">Assignment History</h3>
              {assignments.length === 0 ? (
                <div className="text-center py-12">
                  <User className="mx-auto h-12 w-12 text-gray-400" />
                  <h3 className="mt-2 text-sm font-medium text-gray-900">No assignment history</h3>
                  <p className="mt-1 text-sm text-gray-500">This loan has never been assigned to an officer.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {assignments.map((assignment, index) => (
                    <div key={index} className="border rounded-lg p-4">
                      <div className="flex justify-between">
                        <div>
                          <p className="text-sm font-medium">Assigned To: {assignment.assigned_to__username}</p>
                          <p className="text-sm">Assigned By: {assignment.assigned_by__username}</p>
                          <p className="text-sm">Assigned At: {new Date(assignment.assigned_at).toLocaleString()}</p>
                          <p className="text-sm">Reason: {assignment.assignment_reason}</p>
                        </div>
                        <span className={`px-2 py-1 text-xs rounded-full ${
                          assignment.is_active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                        }`}>
                          {assignment.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modals */}
      <CallOptionsModal
        isOpen={isCallOptionsOpen}
        onClose={() => setIsCallOptionsOpen(false)}
        onRecordOnly={() => setIsCreateCallModalOpen(true)}
        loan={main_loan}
        installments={installments}
        defaultInstallmentId={current_month_installment?.id}
      />

      <CreateCallLogModal
        isOpen={isCreateCallModalOpen}
        onClose={() => setIsCreateCallModalOpen(false)}
        onSuccess={handleCallLogSuccess}
        prefillLoanId={main_loan.id}
        prefillInstallmentId={current_month_installment?.id}
        fullLoanDetails={main_loan}
      />

      <SendSMSModal
        isOpen={isSendSMSModalOpen}
        onClose={() => setIsSendSMSModalOpen(false)}
        onSuccess={handleSMSSent}
        loanId={main_loan.loan_id}
        loanUuid={main_loan.id}
        customerName={main_loan.customer_name}
        phoneNumber={main_loan.phone_number}
        currentMonthInstallmentId={current_month_installment?.id}
      />

      {/* Demand Letter Modal */}
      {isDemandLetterModalOpen && demandLetterData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col">
            {/* Header */}
            <div className="flex justify-between items-center p-4 border-b">
              <h2 className="text-xl font-semibold">
                Demand Letter - {demandLetterData.reference}
              </h2>
              <div className="flex space-x-2">
                <Button variant="outline" size="sm" onClick={openEditModal}>
                  <Edit size={16} className="mr-2" />
                  Edit & Regenerate
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadPDF}
                  disabled={isDownloadingPDF}
                >
                  {isDownloadingPDF ? (
                    <Loader2 size={16} className="mr-2 animate-spin" />
                  ) : (
                    <Download size={16} className="mr-2" />
                  )}
                  Download PDF
                </Button>
                <Button
                  size="sm"
                  onClick={handleSendDemandLetterEmail}
                  disabled={isSendingEmail}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {isSendingEmail ? (
                    <Loader2 size={16} className="mr-2 animate-spin" />
                  ) : (
                    <Mail size={16} className="mr-2" />
                  )}
                  Send Email
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setIsDemandLetterModalOpen(false)}>
                  <X size={16} />
                </Button>
              </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-auto p-4">
              {/* Letter info summary */}
              <div className="bg-gray-50 p-4 rounded-lg mb-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div>
                    <p className="text-xs text-gray-500">Document ID</p>
                    <p className="text-sm font-mono">{demandLetterData.document_id}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Verification Code</p>
                    <p className="text-sm font-mono">{demandLetterData.verification_code}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Amount Due</p>
                    <p className="text-sm font-bold text-red-600">
                      KES {demandLetterData.amount_due.toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Generated</p>
                    <p className="text-sm">
                      {new Date(demandLetterData.generated_at).toLocaleString()}
                    </p>
                  </div>
                </div>

                {/* Due Dates Summary */}
                {demandLetterData.letter_data.loan_info && (
                  <div className="mt-4 pt-4 border-t border-gray-200">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs text-gray-500 flex items-center gap-1">
                          <CalendarIcon size={12} />
                          First Payment Due Date
                        </p>
                        <p className="text-sm font-medium">
                          {demandLetterData.letter_data.loan_info.first_payment_due_date || 'N/A'}
                        </p>
                      </div>

                      {demandLetterData.letter_data.loan_info.manual_due_dates &&
                       demandLetterData.letter_data.loan_info.manual_due_dates.length > 0 && (
                        <div>
                          <p className="text-xs text-gray-500 flex items-center gap-1">
                            <CalendarIcon size={12} />
                            Additional Overdue Installment Dates
                          </p>
                          <div className="flex flex-wrap gap-2 mt-1">
                            {demandLetterData.letter_data.loan_info.manual_due_dates.map((date: string, index: number) => (
                              <span
                                key={index}
                                className="text-xs bg-red-100 text-red-700 px-2 py-1 rounded"
                              >
                                {date}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {demandLetterData.letter_data.loan_info.manual_due_dates &&
                     demandLetterData.letter_data.loan_info.manual_due_dates.length > 0 && (
                      <p className="text-xs text-amber-600 mt-2">
                        Note: This letter includes multiple overdue installment dates as indicated above.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Letter preview */}
              {demandLetterData.preview_html ? (
                <div
                  className="border rounded-lg p-4 bg-white overflow-auto max-h-[500px]"
                  dangerouslySetInnerHTML={{ __html: demandLetterData.preview_html }}
                />
              ) : (
                <div className="text-center py-12">
                  <Loader2 size={32} className="mx-auto animate-spin text-gray-400" />
                  <p className="mt-2 text-gray-500">Loading preview...</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Demand Letter Modal - With Installment Due Dates AND Editable Loan Fields */}
      {isEditDemandLetterModalOpen && demandLetterData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            {/* Header */}
            <div className="flex justify-between items-center p-4 border-b">
              <h2 className="text-xl font-semibold">Edit & Regenerate Demand Letter</h2>
              <Button variant="ghost" size="sm" onClick={() => setIsEditDemandLetterModalOpen(false)}>
                <X size={16} />
              </Button>
            </div>

            {/* Warning Banner - Regeneration Notice */}
            <div className="bg-yellow-50 p-4 border-b border-yellow-200">
              <div className="flex items-start">
                <AlertTriangle className="h-5 w-5 text-yellow-600 mr-3 mt-0.5 flex-shrink-0" />
                <div className="text-sm text-yellow-800">
                  <p className="font-medium mb-1">⚠️ Important: This will regenerate the document</p>
                  <p>When you save changes, a <strong>new demand letter</strong> will be generated with a new document ID and verification code. The old version will be replaced. Make sure to download or email the new version.</p>
                </div>
              </div>
            </div>

            {/* Form Content */}
            <div className="flex-1 overflow-auto p-4 space-y-4">
              {/* Customer Name & ID Number */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Customer Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={editFormData.customer_name}
                    onChange={(e) => setEditFormData({...editFormData, customer_name: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    ID Number
                  </label>
                  <input
                    type="text"
                    value={editFormData.id_number}
                    onChange={(e) => setEditFormData({...editFormData, id_number: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., 30123768"
                  />
                </div>
              </div>

              {/* Address Line 1 */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Address Line 1
                </label>
                <input
                  type="text"
                  value={editFormData.address_line1}
                  onChange={(e) => setEditFormData({...editFormData, address_line1: e.target.value})}
                  placeholder="P.O BOX 35 - 60402"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                />
              </div>

              {/* Address Line 2 (City) */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Address Line 2 (City)
                </label>
                <input
                  type="text"
                  value={editFormData.address_line2}
                  onChange={(e) => setEditFormData({...editFormData, address_line2: e.target.value})}
                  placeholder="IGOJI"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                />
              </div>

              {/* Phone & Email */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Phone Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    value={editFormData.phone}
                    onChange={(e) => setEditFormData({...editFormData, phone: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">Primary contact number</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={editFormData.email}
                    onChange={(e) => setEditFormData({...editFormData, email: e.target.value})}
                    className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500 ${
                      editFormData.email !== demandLetterData?.letter_data.customer.email
                        ? 'border-yellow-500 bg-yellow-50'
                        : 'border-gray-300'
                    }`}
                    placeholder="customer@example.com"
                  />
                  {/* Email change warning */}
                  {editFormData.email !== demandLetterData?.letter_data.customer.email && (
                    <div className="flex items-start mt-1">
                      <AlertTriangle size={12} className="text-yellow-600 mr-1 mt-0.5 flex-shrink-0" />
                      <p className="text-xs text-yellow-600">
                        Email changed from <strong>{demandLetterData?.letter_data.customer.email || 'Not set'}</strong> to <strong>{editFormData.email || 'Not set'}</strong>. Future emails will be sent to the new address only.
                      </p>
                    </div>
                  )}
                  {/* No email warning */}
                  {!editFormData.email && (
                    <div className="flex items-start mt-1">
                      <AlertTriangle size={12} className="text-red-600 mr-1 mt-0.5 flex-shrink-0" />
                      <p className="text-xs text-red-600">
                        No email address provided. You won't be able to send the demand letter via email until you add an email address.
                      </p>
                    </div>
                  )}
                  {/* Email unchanged info */}
                  {editFormData.email === demandLetterData?.letter_data.customer.email && editFormData.email && (
                    <p className="text-xs text-green-600 mt-1">
                      ✓ Email unchanged. Current email: {editFormData.email}
                    </p>
                  )}
                </div>
              </div>

              {/* Amount Due & Reference */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Amount Due (KES) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={editFormData.amount_due}
                    onChange={(e) => setEditFormData({...editFormData, amount_due: parseFloat(e.target.value)})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">This will update the amount due in the letter</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Reference Number
                  </label>
                  <input
                    type="text"
                    value={editFormData.reference}
                    onChange={(e) => setEditFormData({...editFormData, reference: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., CHB-KTG-057"
                  />
                  <p className="text-xs text-gray-500 mt-1">This is the loan offer ID from the system</p>
                </div>
              </div>

              {/* --- NEW SECTION: Editable Loan Information Fields --- */}
              <div className="border rounded-lg p-4 bg-blue-50">
                <label className="text-base font-semibold mb-3 block">
                  <DollarSign className="inline h-4 w-4 mr-1" />
                  Loan Information
                  <span className="text-xs text-gray-500 ml-2">(Edit loan details)</span>
                </label>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Principal Loan (KES) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={editFormData.principal_amount}
                      onChange={(e) => setEditFormData({...editFormData, principal_amount: parseFloat(e.target.value) || 0})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                      placeholder="120130.00"
                      required
                    />
                    <p className="text-xs text-gray-500 mt-1">The total principal loan amount</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Loan Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      value={editFormData.loan_date ? new Date(editFormData.loan_date).toISOString().split('T')[0] : ''}
                      onChange={(e) => {
                        const dateStr = e.target.value;
                        if (dateStr) {
                          const date = new Date(dateStr);
                          setEditFormData({
                            ...editFormData,
                            loan_date: date.toLocaleDateString('en-US', {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric'
                            })
                          });
                        } else {
                          setEditFormData({...editFormData, loan_date: ''});
                        }
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                      required
                    />
                    <p className="text-xs text-gray-500 mt-1">The date the loan was disbursed</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 mt-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Loan Term (months) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={editFormData.loan_term_months}
                      onChange={(e) => setEditFormData({...editFormData, loan_term_months: parseInt(e.target.value) || 0})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                      placeholder="7"
                      required
                    />
                    <p className="text-xs text-gray-500 mt-1">Total loan term in months</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Monthly Installment (KES) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={editFormData.monthly_installment}
                      onChange={(e) => setEditFormData({...editFormData, monthly_installment: parseFloat(e.target.value) || 0})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                      placeholder="27445.00"
                      required
                    />
                    <p className="text-xs text-gray-500 mt-1">This will update the monthly installment amount in the letter</p>
                  </div>
                </div>

                {/* Preview of formatted loan date */}
                {editFormData.loan_date && (
                  <div className="mt-3 p-2 bg-white rounded border border-gray-200">
                    <span className="text-sm font-medium text-gray-600">Formatted Date: </span>
                    <span className="text-sm text-gray-900">{editFormData.loan_date}</span>
                  </div>
                )}
              </div>
              {/* --- END NEW SECTION --- */}

              {/* Installment Due Dates Section */}
              <div className="border rounded-lg p-4 bg-gray-50">
                <label className="text-base font-semibold mb-2 block">
                  <CalendarIcon className="inline h-4 w-4 mr-1" />
                  Installment Due Dates
                </label>

                {/* Display first payment due date (read-only) */}
                <div className="mb-3">
                  <label className="text-sm text-gray-600">First Payment Due Date (from system)</label>
                  <input
                    type="text"
                    value={demandLetterData?.letter_data.loan_info.first_payment_due_date || 'N/A'}
                    disabled
                    className="w-full px-3 py-2 border border-gray-300 rounded-md bg-gray-100"
                  />
                </div>

                {/* Manual due dates list */}
                <div className="mb-3">
                  <label className="text-sm text-gray-600 mb-2 block">
                    Additional Overdue Installment Dates
                    <span className="text-xs text-gray-500 ml-2">(Optional - add multiple dates)</span>
                  </label>

                  {/* List of manual due dates */}
                  {editFormData.manual_due_dates.length > 0 ? (
                    <div className="space-y-2 mb-3">
                      {editFormData.manual_due_dates.map((date, index) => (
                        <div key={index} className="flex items-center justify-between bg-white border rounded-lg p-2">
                          <div className="flex items-center space-x-2">
                            <CalendarIcon size={16} className="text-gray-500" />
                            <span className="text-sm">{date}</span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveDueDate(date)}
                            className="text-red-600 hover:text-red-700"
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500 mb-3">No additional due dates added</p>
                  )}

                  {/* Add new due date */}
                  <div className="flex items-center space-x-2">
                    <input
                      type="text"
                      placeholder="Enter date (e.g., 19 April 2026)"
                      value={newDueDate}
                      onChange={(e) => setNewDueDate(e.target.value)}
                      onKeyPress={handleKeyPress}
                      className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleAddDueDate}
                      disabled={!newDueDate}
                    >
                      <Plus size={16} className="mr-1" />
                      Add
                    </Button>
                  </div>
                  <p className="text-xs text-gray-500 mt-2">
                    Format example: 19 April 2026, 20 May 2026. These dates will appear in the demand letter.
                  </p>
                </div>
              </div>

              {/* Changes Summary - Updated with new fields */}
              {(editFormData.customer_name !== demandLetterData?.letter_data.customer.name ||
                editFormData.id_number !== demandLetterData?.letter_data.customer.id_number ||
                editFormData.address_line1 !== demandLetterData?.letter_data.customer.address_line1 ||
                editFormData.address_line2 !== demandLetterData?.letter_data.customer.address_line2 ||
                editFormData.phone !== demandLetterData?.letter_data.customer.phone ||
                editFormData.email !== demandLetterData?.letter_data.customer.email ||
                editFormData.amount_due !== demandLetterData?.letter_data.loan_info.amount_due ||
                editFormData.reference !== demandLetterData?.letter_data.reference ||
                editFormData.principal_amount !== demandLetterData?.letter_data.loan_info.principal_amount ||
                editFormData.loan_date !== demandLetterData?.letter_data.loan_info.loan_date ||
                editFormData.loan_term_months !== demandLetterData?.letter_data.loan_info.loan_term_months ||
                editFormData.monthly_installment !== demandLetterData?.letter_data.loan_info.monthly_installment ||
                JSON.stringify(editFormData.manual_due_dates) !== JSON.stringify(demandLetterData?.letter_data.loan_info.manual_due_dates || [])) && (
                <div className="bg-blue-50 p-3 rounded-lg">
                  <p className="text-sm font-medium text-blue-800 mb-2">📝 Changes to be applied:</p>
                  <ul className="text-xs text-blue-700 space-y-1">
                    {editFormData.customer_name !== demandLetterData?.letter_data.customer.name && (
                      <li>• Customer name: "{demandLetterData?.letter_data.customer.name}" → "{editFormData.customer_name}"</li>
                    )}
                    {editFormData.id_number !== demandLetterData?.letter_data.customer.id_number && (
                      <li>• ID number: "{demandLetterData?.letter_data.customer.id_number || 'Not set'}" → "{editFormData.id_number || 'Not set'}"</li>
                    )}
                    {editFormData.address_line1 !== demandLetterData?.letter_data.customer.address_line1 && (
                      <li>• Address line 1: "{demandLetterData?.letter_data.customer.address_line1 || 'Not set'}" → "{editFormData.address_line1 || 'Not set'}"</li>
                    )}
                    {editFormData.address_line2 !== demandLetterData?.letter_data.customer.address_line2 && (
                      <li>• City: "{demandLetterData?.letter_data.customer.address_line2 || 'Not set'}" → "{editFormData.address_line2 || 'Not set'}"</li>
                    )}
                    {editFormData.phone !== demandLetterData?.letter_data.customer.phone && (
                      <li>• Phone: "{demandLetterData?.letter_data.customer.phone}" → "{editFormData.phone}"</li>
                    )}
                    {editFormData.email !== demandLetterData?.letter_data.customer.email && (
                      <li>• Email: "{demandLetterData?.letter_data.customer.email || 'Not set'}" → "{editFormData.email || 'Not set'}"</li>
                    )}
                    {editFormData.amount_due !== demandLetterData?.letter_data.loan_info.amount_due && (
                      <li>• Amount due: KES {demandLetterData?.letter_data.loan_info.amount_due.toLocaleString()} → KES {editFormData.amount_due.toLocaleString()}</li>
                    )}
                    {editFormData.reference !== demandLetterData?.letter_data.reference && (
                      <li>• Reference: "{demandLetterData?.letter_data.reference}" → "{editFormData.reference}"</li>
                    )}
                    {/* NEW: Loan field changes */}
                    {editFormData.principal_amount !== demandLetterData?.letter_data.loan_info.principal_amount && (
                      <li>• Principal amount: KES {demandLetterData?.letter_data.loan_info.principal_amount?.toLocaleString() || '0'} → KES {editFormData.principal_amount.toLocaleString()}</li>
                    )}
                    {editFormData.loan_date !== demandLetterData?.letter_data.loan_info.loan_date && (
                      <li>• Loan date: "{demandLetterData?.letter_data.loan_info.loan_date || 'Not set'}" → "{editFormData.loan_date || 'Not set'}"</li>
                    )}
                    {editFormData.loan_term_months !== demandLetterData?.letter_data.loan_info.loan_term_months && (
                      <li>• Loan term: {demandLetterData?.letter_data.loan_info.loan_term_months || 0} months → {editFormData.loan_term_months} months</li>
                    )}
                    {editFormData.monthly_installment !== demandLetterData?.letter_data.loan_info.monthly_installment && (
                      <li>• Monthly installment: KES {demandLetterData?.letter_data.loan_info.monthly_installment?.toLocaleString() || '0'} → KES {editFormData.monthly_installment.toLocaleString()}</li>
                    )}
                    {JSON.stringify(editFormData.manual_due_dates) !== JSON.stringify(demandLetterData?.letter_data.loan_info.manual_due_dates || []) && (
                      <li>• Installment due dates: {demandLetterData?.letter_data.loan_info.manual_due_dates?.length || 0} date(s) → {editFormData.manual_due_dates.length} date(s)</li>
                    )}
                  </ul>
                </div>
              )}

              {/* Information Note - Updated */}
              <div className="bg-gray-50 p-3 rounded-lg">
                <p className="text-sm text-gray-600">
                  <strong>ℹ️ Note:</strong> You can now edit the principal amount, loan date,
                  loan term, and monthly installment. These changes will be reflected in the
                  regenerated demand letter. Other loan details like interest rate and payment
                  due day are system-calculated and cannot be edited here.
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="flex justify-end space-x-3 p-4 border-t">
              <Button
                variant="outline"
                onClick={() => {
                  // Reset form to original values
                  if (demandLetterData) {
                    setEditFormData({
                      customer_name: demandLetterData.letter_data.customer.name,
                      id_number: demandLetterData.letter_data.customer.id_number,
                      address_line1: demandLetterData.letter_data.customer.address_line1,
                      address_line2: demandLetterData.letter_data.customer.address_line2,
                      phone: demandLetterData.letter_data.customer.phone,
                      email: demandLetterData.letter_data.customer.email,
                      amount_due: demandLetterData.letter_data.loan_info.amount_due,
                      reference: demandLetterData.letter_data.reference,
                      manual_due_dates: demandLetterData.letter_data.loan_info.manual_due_dates || [],
                      // NEW: Reset loan fields
                      principal_amount: demandLetterData.letter_data.loan_info.principal_amount || 0,
                      loan_date: demandLetterData.letter_data.loan_info.loan_date || '',
                      loan_term_months: demandLetterData.letter_data.loan_info.loan_term_months || 0,
                      monthly_installment: demandLetterData.letter_data.loan_info.monthly_installment || 0,
                    });
                    setNewDueDate('');
                  }
                  setIsEditDemandLetterModalOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={handleEditDemandLetter}
                disabled={isGeneratingDemandLetter || !editFormData.customer_name || !editFormData.phone}
                className="bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isGeneratingDemandLetter ? (
                  <>
                    <Loader2 size={16} className="mr-2 animate-spin" />
                    Regenerating...
                  </>
                ) : (
                  <>
                    <FileWarning size={16} className="mr-2" />
                    Save & Regenerate
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}