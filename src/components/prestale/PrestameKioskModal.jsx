import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X, ShieldCheck, Mail, Camera, Upload, FileText, CheckCircle2,
  AlertTriangle, Clock, Banknote, ArrowLeft, ArrowRight, Lock,
  RefreshCw, Eye, Download
} from 'lucide-react';
import { prestaleService } from '../../utils/prestaleService';

const fmtMoney = (v) =>
  Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtTimer = (sec) => {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
};

const maskEmailLocal = (email) => {
  if (!email || !String(email).includes('@')) return 'Sin correo registrado';
  const [local, domain] = String(email).trim().split('@');
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${'•'.repeat(Math.min(5, Math.max(2, local.length - visible.length)))}@${domain}`;
};

const compressImageFile = (file, maxDim = 1400, quality = 0.82) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => resolve({ dataUrl: ev.target.result, mimeType: file.type || 'image/jpeg' });
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d').drawImage(img, 0, 0, width, height);
          resolve({ dataUrl: canvas.toDataURL('image/jpeg', quality), mimeType: 'image/jpeg' });
        } catch (err) {
          resolve({ dataUrl: ev.target.result, mimeType: file.type || 'image/jpeg' });
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });

const DOC_LABELS = {
  HANDWRITTEN_LETTER: 'Carta manuscrita',
  ID_FRONT: 'Cédula (frente)',
  ID_BACK: 'Cédula (reverso)',
  CONTRACT_PDF: 'Contrato firmado (PDF)',
  DEDUCTION_AUTH_PDF: 'Autorización de descuento (PDF)',
  AMORTIZATION_TABLE: 'Tabla de amortización (PDF)',
  BANK_RECEIPT: 'Comprobante bancario',
  ZERO_BALANCE_CERT: 'Constancia de saldo cero'
};

const INST_STATUS_LABELS = {
  PAID: { label: 'Pagada', color: '#16a34a' },
  PENDING: { label: 'Pendiente', color: '#475569' },
  SCHEDULED: { label: 'Programada', color: '#1d4ed8' },
  PARTIAL: { label: 'Pago parcial', color: '#d97706' },
  SUSPENDED: { label: 'Suspendida', color: '#d97706' },
  OVERDUE: { label: 'Vencida', color: '#dc2626' },
  CANCELLED: { label: 'Cancelada', color: '#94a3b8' }
};

const PAYMENT_TYPE_LABELS = {
  PAYROLL_DEDUCTION: 'Descuento de nómina',
  EXTRA_CAPITAL: 'Abono a capital',
  ADVANCE_INSTALLMENT: 'Adelanto de cuota',
  LIQUIDATION: 'Liquidación total',
  DIRECT_PAYMENT: 'Pago directo',
  REVERSAL: 'Reverso'
};

function LoanStepTracker({ status, requiresResign = false }) {
  const stepMap = {
    DRAFT: { num: 1, badge: 'Tu turno ahora', badgeBg: '#fef3c7', badgeFg: '#92400e', next: 'Sube tu carta manuscrita y fotos de tu cédula para enviar tu solicitud.' },
    CORRECTION_REQUESTED: { num: 1, badge: 'Tu turno ahora', badgeBg: '#ffedd5', badgeFg: '#9a3412', next: 'Atiende la observación de administración en tu expediente y vuelve a enviarlo.' },
    PENDING_REVIEW: { num: 2, badge: 'En revisión', badgeBg: '#dbeafe', badgeFg: '#1e40af', next: 'No tienes que hacer nada ahora. Te avisaremos por correo apenas sea evaluada.' },
    APPROVED_RESERVED: {
      num: 3,
      badge: 'Tu turno ahora',
      badgeBg: '#dcfce7',
      badgeFg: '#166534',
      next: requiresResign
        ? '¡Aprobado! Revisa tus cuotas definitivas, firma tu contrato y autorización con OTP, y autoriza el desembolso.'
        : 'Documentos firmados. Pulsa "Autorizar desembolso con código OTP" para que Finanzas realice tu transferencia.'
    },
    DISBURSEMENT_AUTHORIZED: { num: 3, badge: 'Esperando transferencia', badgeBg: '#e0e7ff', badgeFg: '#3730a3', next: 'Ya autorizaste el desembolso. Finanzas depositará en tu cuenta y te llegará confirmación por correo.' },
    ACTIVE: { num: 4, badge: 'En curso', badgeBg: '#dcfce7', badgeFg: '#166534', next: 'Consulta aquí cada cuota y cómo se va saldando en cada nómina.' }
  };
  const cfg = stepMap[status];
  if (!cfg) return null;

  const steps = [
    { num: 1, label: 'Solicitud' },
    { num: 2, label: 'Evaluación' },
    { num: 3, label: 'Desembolso' },
    { num: 4, label: 'Activo' }
  ];

  return (
    <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '16px', padding: '0.9rem 1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.35px' }}>
          Progreso de tu solicitud
        </span>
        <span style={{ background: cfg.badgeBg, color: cfg.badgeFg, padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 800 }}>
          {cfg.badge}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.35rem', marginBottom: '0.7rem' }}>
        {steps.map((s) => {
          const isDone = cfg.num > s.num || (status === 'ACTIVE' && s.num === 4);
          const isCur = cfg.num === s.num && status !== 'ACTIVE';
          return (
            <div key={s.num} style={{ textAlign: 'center' }}>
              <div style={{
                width: '26px',
                height: '26px',
                lineHeight: '26px',
                borderRadius: '50%',
                margin: '0 auto 0.25rem',
                background: isDone ? '#16a34a' : isCur ? '#1d4ed8' : '#e2e8f0',
                color: (isDone || isCur) ? '#ffffff' : '#64748b',
                fontSize: '0.75rem',
                fontWeight: 900
              }}>
                {isDone ? '✓' : s.num}
              </div>
              <div style={{ fontSize: '0.68rem', fontWeight: (isDone || isCur) ? 800 : 600, color: isDone ? '#166534' : isCur ? '#1e3a8a' : '#94a3b8' }}>
                {s.label}
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ background: '#f8fafc', borderRadius: '10px', padding: '0.55rem 0.75rem', fontSize: '0.76rem', color: '#334155', lineHeight: 1.4 }}>
        <strong style={{ color: '#0f172a' }}>Siguiente paso:</strong> {cfg.next}
      </div>
    </div>
  );
}

export default function PrestameKioskModal({ employee, isOpen, onClose }) {
  // Core session & privacy states
  const [view, setView] = useState('otp_access'); // otp_access | hub | simulator | expediente | submitted | disbursement_otp | disbursement_done
  const [kioskToken, setKioskToken] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // OTP Access
  const [accessChallenge, setAccessChallenge] = useState(null);
  const [accessOtpCode, setAccessOtpCode] = useState('');

  // Authenticated Hub data
  const [meData, setMeData] = useState(null);
  const [hubTab, setHubTab] = useState('calendario'); // calendario | pagos | documentos

  // Simulator
  const [simAmount, setSimAmount] = useState(5000);
  const [simTermMonths, setSimTermMonths] = useState(3);
  const [simPreview, setSimPreview] = useState(null);

  // Active application / expediente
  const [currentLoan, setCurrentLoan] = useState(null);
  const [renderedDocs, setRenderedDocs] = useState({ contract: null, deduction_auth: null });
  const [checklist, setChecklist] = useState(null);
  const [localThumbs, setLocalThumbs] = useState({});

  // Document signing OTP sub-modal
  const [signingDocType, setSigningDocType] = useState(null); // 'CONTRACT' | 'DEDUCTION_AUTH' | null
  const [signChallenge, setSignChallenge] = useState(null);
  const [signOtpCode, setSignOtpCode] = useState('');

  // Disbursement OTP
  const [disbLoan, setDisbLoan] = useState(null);
  const [disbChallenge, setDisbChallenge] = useState(null);
  const [disbOtpCode, setDisbOtpCode] = useState('');

  // Live Camera Capture
  const [cameraDocType, setCameraDocType] = useState(null); // 'HANDWRITTEN_LETTER' | 'ID_FRONT' | 'ID_BACK' | null
  const [cameraFacing, setCameraFacing] = useState('environment');
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraDocType(null);
  }, []);

  const resetAndClose = useCallback(() => {
    stopCamera();
    setKioskToken(null);
    setRemainingSeconds(0);
    setAccessChallenge(null);
    setAccessOtpCode('');
    setMeData(null);
    setCurrentLoan(null);
    setRenderedDocs({ contract: null, deduction_auth: null });
    setChecklist(null);
    setLocalThumbs({});
    setSigningDocType(null);
    setSignChallenge(null);
    setSignOtpCode('');
    setDisbLoan(null);
    setDisbChallenge(null);
    setDisbOtpCode('');
    setError('');
    setView('otp_access');
    onClose();
  }, [stopCamera, onClose]);

  // Reset when modal opens for a new employee
  useEffect(() => {
    if (isOpen && employee) {
      stopCamera();
      setView('otp_access');
      setKioskToken(null);
      setRemainingSeconds(0);
      setAccessChallenge(null);
      setAccessOtpCode('');
      setMeData(null);
      setError('');
    }
  }, [isOpen, employee?.id, stopCamera]);

  // Auto-logout countdown timer
  useEffect(() => {
    if (!kioskToken || remainingSeconds <= 0) return;
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          resetAndClose();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [kioskToken, remainingSeconds > 0, resetAndClose]);

  // Start camera stream when cameraDocType changes
  useEffect(() => {
    if (!cameraDocType) return;
    let cancelled = false;
    (async () => {
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: cameraFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        setError('No se pudo abrir la cámara. Puedes usar la opción "Subir foto" para adjuntar la imagen.');
        setCameraDocType(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cameraDocType, cameraFacing]);

  const loadHub = useCallback(async (token) => {
    const data = await prestaleService.getKioskMe(token);
    setMeData(data);
    const minAmt = Number(data?.evaluation?.limits?.minAmount || 1000);
    const maxAmt = Number(data?.evaluation?.limits?.maxLoanCapital || 0);
    const maxTerm = Number(data?.evaluation?.limits?.maxTermMonths || 6);
    const defaultAmt = maxAmt >= minAmt ? Math.min(maxAmt, Math.max(minAmt, 5000)) : minAmt;
    setSimAmount(defaultAmt);
    setSimTermMonths(Math.min(maxTerm, 3));
    return data;
  }, []);

  // Live simulation preview & dynamic max capital for selected term
  const computeMaxForTerm = useCallback((evalObj, termMonthsVal) => {
    if (!evalObj?.limits) return 0;
    const lim = evalObj.limits;
    const fallback = Number(lim.maxLoanCapital || 0);
    if (lim.maxPeriodicPayment === undefined || lim.maxPeriodicPayment === null) return fallback;
    const freq = String(lim.paymentFrequency || 'quincenal').toLowerCase() === 'mensual' ? 'mensual' : 'quincenal';
    const months = Math.max(1, Number(termMonthsVal || 1));
    const instCount = freq === 'mensual' ? months : months * 2;
    const rate = Number(lim.monthlyInterestRate || 0);
    const totalFactor = 1 + (rate / 100) * months;
    const capacityForTerm = Number(lim.maxPeriodicPayment) > 0
      ? (Number(lim.maxPeriodicPayment) * instCount) / totalFactor
      : 0;
    const cap = Math.min(
      capacityForTerm,
      Number(lim.coverageMax || 0),
      Number(lim.fundAvailable || 0),
      Number(lim.individualMax || 50000)
    );
    return Math.max(0, Math.floor(cap / 100) * 100);
  }, []);

  useEffect(() => {
    if (view !== 'simulator' || !meData?.evaluation) return;
    const lim = meData.evaluation.limits;
    const rate = Number(lim.monthlyInterestRate || 10);
    const freq = lim.paymentFrequency || 'quincenal';
    const months = Math.max(1, Number(simTermMonths || 1));
    const minAmt = Number(lim.minAmount || 1000);
    const maxForTerm = computeMaxForTerm(meData.evaluation, months);
    const clampedAmount = (maxForTerm >= minAmt && Number(simAmount) > maxForTerm)
      ? maxForTerm
      : Number(simAmount || 0);
    if (clampedAmount !== Number(simAmount)) {
      setSimAmount(clampedAmount);
    }
    const principal = Math.max(0, clampedAmount);
    const totalInterest = Math.round(principal * (rate / 100) * months * 100) / 100;
    const totalPayable = Math.round((principal + totalInterest) * 100) / 100;
    const installmentCount = freq === 'mensual' ? months : months * 2;
    const installmentAmount = Math.round((totalPayable / installmentCount) * 100) / 100;
    const capitalCuota = Math.round((principal / installmentCount) * 100) / 100;
    const interestCuota = Math.round((totalInterest / installmentCount) * 100) / 100;
    const basePeriodIncome = Number(meData.evaluation.salary.avgMonthlySalary || 0) / (freq === 'mensual' ? 1 : 2);
    const commitmentPct = basePeriodIncome > 0 ? Math.round((installmentAmount / basePeriodIncome) * 10000) / 100 : 0;

    setSimPreview({
      principal,
      months,
      rate,
      freq,
      installmentCount,
      totalInterest,
      totalPayable,
      installmentAmount,
      capitalCuota,
      interestCuota,
      commitmentPct,
      maxForTerm
    });
  }, [view, simAmount, simTermMonths, meData, computeMaxForTerm]);

  if (!isOpen || !employee) return null;

  // --- Handlers ---
  const handleSendAccessOtp = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.sendKioskAccessOtp(employee.id);
      setAccessChallenge(res);
      setAccessOtpCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAccessOtp = async (e) => {
    e.preventDefault();
    if (!accessChallenge?.challengeId) return;
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.verifyKioskAccessOtp(employee.id, accessChallenge.challengeId, accessOtpCode.trim());
      setKioskToken(res.token);
      setRemainingSeconds(Number(res.expiresInSeconds || 300));
      await loadHub(res.token);
      setView('hub');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDraft = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.createKioskApplication(kioskToken, simAmount, simTermMonths);
      setCurrentLoan(res.loan);
      setRenderedDocs(res.rendered_documents);
      setChecklist(res.checklist);
      setLocalThumbs({});
      setView('expediente');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleResumeExpediente = async (loan) => {
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.getKioskApplicationTemplates(kioskToken, loan.id);
      setCurrentLoan(res.loan);
      setRenderedDocs(res.rendered_documents);
      setChecklist(res.checklist);
      setLocalThumbs({});
      setView('expediente');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadDocPayload = async (docType, dataUrl, mimeType) => {
    if (!currentLoan) return;
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.uploadKioskDocument(kioskToken, currentLoan.id, docType, dataUrl, mimeType);
      setChecklist(res.checklist);
      setLocalThumbs((prev) => ({ ...prev, [docType]: dataUrl }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleFilePicked = async (docType, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { dataUrl, mimeType } = await compressImageFile(file);
      await uploadDocPayload(docType, dataUrl, mimeType);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCaptureCameraFrame = async () => {
    if (!videoRef.current || !cameraDocType) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const maxDim = 1400;
    let w = video.videoWidth || 1280;
    let h = video.videoHeight || 720;
    if (w > maxDim || h > maxDim) {
      if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
      else { w = Math.round((w * maxDim) / h); h = maxDim; }
    }
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const targetType = cameraDocType;
    stopCamera();
    await uploadDocPayload(targetType, dataUrl, 'image/jpeg');
  };

  const handleOpenSignModal = (docType) => {
    setError('');
    setSigningDocType(docType);
    setSignChallenge(null);
    setSignOtpCode('');
  };

  const handleSendSignOtp = async () => {
    if (!currentLoan || !signingDocType) return;
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.sendKioskSignOtp(kioskToken, currentLoan.id, signingDocType);
      setSignChallenge(res);
      setSignOtpCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifySignOtp = async (e) => {
    e.preventDefault();
    if (!currentLoan || !signingDocType || !signChallenge?.challengeId) return;
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.verifyKioskSignOtp(
        kioskToken,
        currentLoan.id,
        signingDocType,
        signChallenge.challengeId,
        signOtpCode.trim()
      );
      setChecklist(res.checklist);
      setSigningDocType(null);
      setSignChallenge(null);
      setSignOtpCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitApplication = async () => {
    if (!currentLoan) return;
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.submitKioskApplication(kioskToken, currentLoan.id);
      setCurrentLoan((prev) => ({ ...prev, status: res.status }));
      setView('submitted');
      await loadHub(kioskToken);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleStartDisbursementOtp = async (loan) => {
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.sendKioskDisbursementOtp(kioskToken, loan.id);
      setDisbLoan(loan);
      setDisbChallenge(res);
      setDisbOtpCode('');
      setView('disbursement_otp');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDisbursement = async (e) => {
    e.preventDefault();
    if (!disbLoan || !disbChallenge?.challengeId) return;
    setError('');
    setBusy(true);
    try {
      await prestaleService.confirmKioskDisbursement(kioskToken, disbLoan.id, disbChallenge.challengeId, disbOtpCode.trim());
      setView('disbursement_done');
      await loadHub(kioskToken);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenDoc = async (docId) => {
    setError('');
    try {
      await prestaleService.openKioskDocument(kioskToken, docId);
    } catch (err) {
      setError(err.message);
    }
  };

  // --- Derived Hub Lists ---
  const loans = meData?.loans || [];
  const activeLoan = loans.find((l) => l.status === 'ACTIVE');
  const approvedLoan = loans.find((l) => l.status === 'APPROVED_RESERVED');
  const draftLoan = loans.find((l) => ['DRAFT', 'CORRECTION_REQUESTED'].includes(l.status));
  const waitingLoan = loans.find((l) => ['PENDING_REVIEW', 'DISBURSEMENT_AUTHORIZED'].includes(l.status));
  const latestRejectedLoan = (!activeLoan && !approvedLoan && !draftLoan && !waitingLoan && loans[0]?.status === 'REJECTED')
    ? loans[0]
    : null;
  const liquidatedLoans = loans.filter((l) => l.status === 'LIQUIDATED').slice(0, 3);
  const evaluation = meData?.evaluation;

  const isReSigningApproved = currentLoan?.status === 'APPROVED_RESERVED';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 10050, background: 'rgba(15, 23, 42, 0.85)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ width: '100%', maxWidth: '680px', maxHeight: '94vh', background: '#f8fafc', borderRadius: '24px', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 60px rgba(0,0,0,0.45)', border: '1px solid #cbd5e1', color: '#0f172a' }}>

        {/* Top Préstame Brand Bar */}
        <div style={{ background: 'linear-gradient(135deg, #1d4ed8 0%, #1e3a8a 100%)', color: '#ffffff', padding: '1rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#ffffff', color: '#1d4ed8', fontWeight: 900, fontSize: '1.15rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              P
            </div>
            <div>
              <div style={{ fontWeight: 900, fontSize: '1.05rem', lineHeight: 1.1 }}>Préstame</div>
              <div style={{ fontSize: '0.72rem', color: '#bfdbfe' }}>{employee.nombre}</div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            {kioskToken && remainingSeconds > 0 && (
              <span style={{ background: remainingSeconds < 60 ? '#dc2626' : 'rgba(255,255,255,0.18)', padding: '0.25rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <Clock size={12} /> {fmtTimer(remainingSeconds)}
              </span>
            )}
            <button
              type="button"
              onClick={resetAndClose}
              style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#ffffff', width: '34px', height: '34px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              title="Finalizar consulta y cerrar sesión privada"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem' }}>
          {error && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '0.75rem 1rem', borderRadius: '12px', fontSize: '0.82rem', fontWeight: 700, marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          {/* VIEW 1: OTP ACCESS */}
          {view === 'otp_access' && (
            <div style={{ background: '#ffffff', borderRadius: '18px', border: '1px solid #e2e8f0', padding: '1.5rem' }}>
              <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.2rem', fontWeight: 900, color: '#0f172a' }}>Verifica tu identidad</h3>
              <p style={{ margin: '0 0 1.25rem', fontSize: '0.84rem', color: '#64748b' }}>
                Enviaremos un código único de 6 dígitos a tu correo personal registrado. Por seguridad, no es posible cambiar el correo desde esta pantalla.
              </p>

              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '0.9rem 1rem', marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Empleado</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '0.6rem' }}>{employee.nombre}</div>
                <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Correo registrado</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#1d4ed8', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Mail size={15} /> {accessChallenge?.maskedEmail || maskEmailLocal(employee.email)}
                </div>
              </div>

              {!accessChallenge ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSendAccessOtp}
                  style={{ width: '100%', padding: '0.9rem', background: '#1d4ed8', color: '#ffffff', border: 'none', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 800, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.7 : 1 }}
                >
                  {busy ? 'Enviando código...' : 'Enviar código a mi correo'}
                </button>
              ) : (
                <form onSubmit={handleVerifyAccessOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                      Código de seguridad (6 dígitos)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoFocus
                      placeholder="••••••"
                      value={accessOtpCode}
                      onChange={(e) => setAccessOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      style={{ width: '100%', padding: '0.85rem', fontSize: '1.5rem', textAlign: 'center', letterSpacing: '10px', fontWeight: 900, borderRadius: '12px', border: '2px solid #2563eb', boxSizing: 'border-box', outline: 'none' }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || accessOtpCode.length !== 6}
                    style={{ width: '100%', padding: '0.9rem', background: '#1d4ed8', color: '#ffffff', border: 'none', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 800, cursor: busy ? 'wait' : 'pointer', opacity: (busy || accessOtpCode.length !== 6) ? 0.65 : 1 }}
                  >
                    {busy ? 'Verificando...' : 'Verificar identidad'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSendAccessOtp}
                    style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Reenviar código
                  </button>
                </form>
              )}
            </div>
          )}

          {/* VIEW 2: HUB / CONSULTA PRIVADA */}
          {view === 'hub' && evaluation && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>

              {/* Visual 4-Step Progress Tracker */}
              {(() => {
                const trackedLoan = activeLoan || approvedLoan || waitingLoan || draftLoan;
                if (!trackedLoan) return null;
                const reqResign = trackedLoan.status === 'APPROVED_RESERVED' &&
                  (!trackedLoan.checklist?.hasContractSigned || !trackedLoan.checklist?.hasDeductionAuthSigned);
                return <LoanStepTracker status={trackedLoan.status} requiresResign={reqResign} />;
              })()}

              {/* APPROVED RESERVED -> DESEMBOLSAR */}
              {approvedLoan && (
                <div style={{ background: 'linear-gradient(135deg, #1d4ed8, #1e40af)', color: '#ffffff', borderRadius: '18px', padding: '1.25rem' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#bfdbfe', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Aprobada · Pendiente de desembolso · {approvedLoan.reference}
                  </div>
                  <div style={{ fontSize: '1.85rem', fontWeight: 900, margin: '0.2rem 0' }}>RD$ {fmtMoney(approvedLoan.approved_amount || approvedLoan.requested_amount)}</div>
                  {Number(approvedLoan.approved_amount || approvedLoan.requested_amount) !== Number(approvedLoan.requested_amount) && (
                    <div style={{ display: 'inline-block', background: '#f59e0b', color: '#0f172a', padding: '0.25rem 0.65rem', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 900, marginBottom: '0.6rem' }}>
                      Aprobación parcial: Solicitado RD$ {fmtMoney(approvedLoan.requested_amount)} → Aprobado RD$ {fmtMoney(approvedLoan.approved_amount)}
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', background: 'rgba(255,255,255,0.12)', borderRadius: '12px', padding: '0.75rem 0.9rem', fontSize: '0.78rem', marginBottom: approvedLoan.correction_notes ? '0.6rem' : '0.95rem' }}>
                    <div><span style={{ color: '#bfdbfe', display: 'block', fontSize: '0.68rem' }}>Plazo</span><strong>{approvedLoan.term_months} meses ({approvedLoan.installment_count} cuotas {approvedLoan.payment_frequency === 'mensual' ? 'mensuales' : 'quincenales'})</strong></div>
                    <div><span style={{ color: '#bfdbfe', display: 'block', fontSize: '0.68rem' }}>Cuota {approvedLoan.payment_frequency === 'mensual' ? 'mensual' : 'quincenal'}</span><strong style={{ fontSize: '0.95rem' }}>RD$ {fmtMoney(approvedLoan.installment_amount)}</strong></div>
                    <div><span style={{ color: '#bfdbfe', display: 'block', fontSize: '0.68rem' }}>Interés</span><strong>{approvedLoan.monthly_interest_rate}% mensual</strong></div>
                    <div><span style={{ color: '#bfdbfe', display: 'block', fontSize: '0.68rem' }}>Total a pagar</span><strong>RD$ {fmtMoney(approvedLoan.total_payable)}</strong></div>
                    <div style={{ gridColumn: '1 / -1' }}><span style={{ color: '#bfdbfe', display: 'block', fontSize: '0.68rem' }}>Cuenta destino</span><strong>{approvedLoan.bank_name ? `${approvedLoan.bank_name} •••• ${approvedLoan.bank_account_last4}` : 'Por confirmar'}</strong></div>
                  </div>
                  {approvedLoan.correction_notes && (
                    <div style={{ background: 'rgba(255,255,255,0.14)', borderRadius: '10px', padding: '0.6rem 0.8rem', fontSize: '0.78rem', color: '#fff', marginBottom: '0.9rem' }}>
                      <strong>Nota de administración:</strong> {approvedLoan.correction_notes}
                    </div>
                  )}
                  {(!approvedLoan.checklist?.hasContractSigned || !approvedLoan.checklist?.hasDeductionAuthSigned) ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResumeExpediente(approvedLoan)}
                      style={{ width: '100%', padding: '0.85rem', background: '#f59e0b', color: '#0f172a', border: 'none', borderRadius: '12px', fontWeight: 900, fontSize: '0.9rem', cursor: 'pointer' }}
                    >
                      Revisar cuotas, firmar contrato y autorizar desembolso
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStartDisbursementOtp(approvedLoan)}
                      style={{ width: '100%', padding: '0.85rem', background: '#ffffff', color: '#1d4ed8', border: 'none', borderRadius: '12px', fontWeight: 900, fontSize: '0.92rem', cursor: 'pointer' }}
                    >
                      {busy ? 'Enviando código...' : 'Autorizar desembolso con código OTP'}
                    </button>
                  )}
                </div>
              )}

              {/* WAITING STATUS */}
              {waitingLoan && (
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '16px', padding: '1rem' }}>
                  <div style={{ fontWeight: 900, color: '#1e3a8a', fontSize: '0.95rem' }}>
                    {waitingLoan.status === 'PENDING_REVIEW'
                      ? '⏳ Solicitud enviada · Pendiente de evaluación'
                      : '🏦 Desembolso autorizado · Pendiente de depósito bancario'}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#1e40af', marginTop: '0.3rem' }}>
                    {waitingLoan.status === 'PENDING_REVIEW'
                      ? <>Referencia: <strong>{waitingLoan.reference}</strong> · RD$ {fmtMoney(waitingLoan.requested_amount)} · {waitingLoan.term_months} {Number(waitingLoan.term_months) === 1 ? 'mes' : 'meses'} · {waitingLoan.monthly_interest_rate}% mensual · Pago {waitingLoan.payment_frequency === 'mensual' ? 'mensual' : 'quincenal'}</>
                      : <>Referencia: <strong>{waitingLoan.reference}</strong> · RD$ {fmtMoney(waitingLoan.approved_amount || waitingLoan.requested_amount)} ({waitingLoan.term_months} meses / {waitingLoan.installment_count} cuotas de RD$ {fmtMoney(waitingLoan.installment_amount)})</>}
                  </div>
                  {waitingLoan.created_at && waitingLoan.status === 'PENDING_REVIEW' && (
                    <div style={{ fontSize: '0.75rem', color: '#3b82f6', marginTop: '0.2rem' }}>
                      Enviada el {new Date(waitingLoan.created_at).toLocaleDateString('es-DO')}. Cuando sea revisada verás aquí si fue aprobada o rechazada.
                    </div>
                  )}
                  {waitingLoan.status === 'DISBURSEMENT_AUTHORIZED' && (
                    <div style={{ fontSize: '0.76rem', color: '#3b82f6', marginTop: '0.25rem' }}>
                      Cuenta destino: {waitingLoan.bank_name ? `${waitingLoan.bank_name} •••• ${waitingLoan.bank_account_last4}` : 'Por confirmar'}. Tu préstamo aún no tiene deuda activa hasta que Finanzas confirme la transferencia bancaria.
                    </div>
                  )}
                </div>
              )}

              {/* LATEST REJECTED LOAN */}
              {latestRejectedLoan && (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '16px', padding: '1rem' }}>
                  <div style={{ fontWeight: 900, color: '#991b1b', fontSize: '0.95rem' }}>
                    Solicitud rechazada · {latestRejectedLoan.reference}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#b91c1c', marginTop: '0.25rem' }}>
                    Monto solicitado: <strong>RD$ {fmtMoney(latestRejectedLoan.requested_amount)}</strong>
                    {latestRejectedLoan.created_at ? ` · ${new Date(latestRejectedLoan.created_at).toLocaleDateString('es-DO')}` : ''}
                  </div>
                  {latestRejectedLoan.rejection_reason && (
                    <div style={{ marginTop: '0.5rem', background: '#ffffff', border: '1px solid #fecaca', borderRadius: '10px', padding: '0.6rem 0.8rem', fontSize: '0.8rem', color: '#7f1d1d' }}>
                      <strong>Motivo:</strong> {latestRejectedLoan.rejection_reason}
                    </div>
                  )}
                </div>
              )}

              {/* DRAFT / CORRECTION */}
              {draftLoan && (
                <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '16px', padding: '1rem' }}>
                  <div style={{ fontWeight: 900, color: '#92400e', fontSize: '0.95rem' }}>
                    {draftLoan.status === 'CORRECTION_REQUESTED' ? '⚠️ Corrección solicitada' : '📝 Solicitud en borrador'} · {draftLoan.reference}
                  </div>
                  {draftLoan.correction_notes && (
                    <p style={{ margin: '0.35rem 0', fontSize: '0.8rem', color: '#78350f' }}>{draftLoan.correction_notes}</p>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleResumeExpediente(draftLoan)}
                    style={{ marginTop: '0.5rem', padding: '0.6rem 1.1rem', background: '#d97706', color: '#ffffff', border: 'none', borderRadius: '10px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                  >
                    Continuar expediente
                  </button>
                </div>
              )}

              {/* ACTIVE LOAN DETAIL (PDF Pág. 13) */}
              {activeLoan && (
                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '18px', padding: '1.25rem' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>Saldo pendiente · {activeLoan.reference}</div>
                  <div style={{ fontSize: '2rem', fontWeight: 900, color: '#1d4ed8', margin: '0.15rem 0 0.6rem' }}>
                    RD$ {fmtMoney(activeLoan.total_balance)}
                  </div>
                  {(() => {
                    const insts = activeLoan.installments || [];
                    const paidCnt = insts.filter((i) => i.status === 'PAID').length;
                    const totalCnt = insts.length || activeLoan.installment_count || 1;
                    const pct = Math.min(100, Math.round((paidCnt / totalCnt) * 100));
                    const nextInst = insts.find((i) => ['PENDING', 'SCHEDULED', 'PARTIAL', 'OVERDUE'].includes(i.status));
                    return (
                      <>
                        <div style={{ height: '8px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.35rem' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: '#1d4ed8' }} />
                        </div>
                        <div style={{ fontSize: '0.76rem', color: '#475569', fontWeight: 700, marginBottom: '0.9rem' }}>
                          {paidCnt} de {totalCnt} cuotas pagadas
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', background: '#f8fafc', padding: '0.75rem', borderRadius: '12px', fontSize: '0.8rem', marginBottom: '0.9rem' }}>
                          <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Capital prestado</span><strong>RD$ {fmtMoney(activeLoan.approved_amount || activeLoan.requested_amount)}</strong></div>
                          <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Intereses totales</span><strong>RD$ {fmtMoney(activeLoan.total_interest)}</strong></div>
                          <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Capital pendiente</span><strong>RD$ {fmtMoney(activeLoan.capital_balance)}</strong></div>
                          <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Próxima cuota</span><strong>RD$ {fmtMoney(nextInst?.total_amount || activeLoan.installment_amount)}</strong></div>
                        </div>

                        <div style={{ display: 'flex', gap: '0.4rem', borderBottom: '1px solid #e2e8f0', marginBottom: '0.75rem' }}>
                          {[['calendario', 'Calendario'], ['pagos', 'Historial'], ['documentos', 'Documentos']].map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setHubTab(key)}
                              style={{ padding: '0.5rem 0.85rem', border: 'none', background: 'none', borderBottom: hubTab === key ? '2px solid #1d4ed8' : '2px solid transparent', color: hubTab === key ? '#1d4ed8' : '#64748b', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        {hubTab === 'calendario' && (
                          <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem' }}>
                              <thead>
                                <tr style={{ color: '#64748b', borderBottom: '1px solid #e2e8f0' }}>
                                  <th style={{ textAlign: 'left', padding: '0.35rem' }}>#</th>
                                  <th style={{ textAlign: 'left', padding: '0.35rem' }}>Fecha</th>
                                  <th style={{ textAlign: 'right', padding: '0.35rem' }}>Capital</th>
                                  <th style={{ textAlign: 'right', padding: '0.35rem' }}>Interés</th>
                                  <th style={{ textAlign: 'right', padding: '0.35rem' }}>Total</th>
                                  <th style={{ textAlign: 'center', padding: '0.35rem' }}>Estado</th>
                                </tr>
                              </thead>
                              <tbody>
                                {insts.map((i) => {
                                  const st = INST_STATUS_LABELS[i.status] || { label: i.status, color: '#475569' };
                                  return (
                                    <tr key={i.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                      <td style={{ padding: '0.35rem', fontWeight: 700 }}>{String(i.installment_number).padStart(2, '0')}</td>
                                      <td style={{ padding: '0.35rem', whiteSpace: 'nowrap' }}>{String(i.due_date).split('T')[0]}</td>
                                      <td style={{ padding: '0.35rem', textAlign: 'right' }}>{fmtMoney(i.capital_amount)}</td>
                                      <td style={{ padding: '0.35rem', textAlign: 'right' }}>{fmtMoney(i.interest_amount)}</td>
                                      <td style={{ padding: '0.35rem', textAlign: 'right', fontWeight: 800 }}>{fmtMoney(i.total_amount)}</td>
                                      <td style={{ padding: '0.35rem', textAlign: 'center', fontWeight: 800, color: st.color }}>{st.label}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {hubTab === 'pagos' && (
                          <div style={{ maxHeight: '180px', overflowY: 'auto', fontSize: '0.78rem' }}>
                            {(activeLoan.payments || []).length === 0 ? (
                              <p style={{ color: '#64748b', textAlign: 'center', margin: '1rem 0' }}>Aún no hay pagos registrados.</p>
                            ) : (
                              activeLoan.payments.map((p) => (
                                <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.45rem 0', borderBottom: '1px solid #f1f5f9' }}>
                                  <div>
                                    <strong>{PAYMENT_TYPE_LABELS[p.payment_type] || p.payment_type}</strong>
                                    <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{String(p.payment_date).split('T')[0]} · {p.payment_method || ''}</div>
                                  </div>
                                  <strong style={{ color: Number(p.amount) < 0 ? '#dc2626' : '#16a34a' }}>RD$ {fmtMoney(p.amount)}</strong>
                                </div>
                              ))
                            )}
                          </div>
                        )}

                        {hubTab === 'documentos' && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                            {(activeLoan.documents || []).map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => handleOpenDoc(d.id)}
                                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.55rem 0.75rem', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700, color: '#0f172a' }}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}><FileText size={14} color="#1d4ed8" /> {DOC_LABELS[d.doc_type] || d.doc_type} (v{d.version})</span>
                                <Download size={14} color="#64748b" />
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}

              {/* NEW LOAN / ELIGIBILITY CARD */}
              {!activeLoan && !draftLoan && !waitingLoan && !approvedLoan && (
                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '18px', padding: '1.25rem' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Disponibilidad estimada</div>
                  <div style={{ fontSize: '1.85rem', fontWeight: 900, color: evaluation.eligible ? '#1d4ed8' : '#64748b', margin: '0.2rem 0 0.75rem' }}>
                    {evaluation.eligible ? `Hasta RD$ ${fmtMoney(evaluation.limits.maxLoanCapital)}` : 'No disponible actualmente'}
                  </div>
                  {!evaluation.eligible ? (
                    <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.82rem', color: '#b91c1c' }}>
                      {evaluation.blockingReasons.map((r, i) => <li key={i} style={{ marginBottom: '0.25rem' }}>{r}</li>)}
                    </ul>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setView('simulator')}
                      style={{ width: '100%', padding: '0.9rem', background: '#1d4ed8', color: '#ffffff', border: 'none', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                    >
                      <Banknote size={18} /> Solicitar préstamo
                    </button>
                  )}
                </div>
              )}

              {/* RECENT LIQUIDATED LOANS (access to Constancia de Saldo Cero) */}
              {liquidatedLoans.length > 0 && (
                <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '18px', padding: '1rem 1.2rem' }}>
                  <div style={{ fontWeight: 900, color: '#065f46', fontSize: '0.92rem', marginBottom: '0.5rem' }}>
                    Préstamos liquidados recientes
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    {liquidatedLoans.map((liq) => {
                      const sortedDocs = [...(liq.documents || [])].sort((a, b) =>
                        a.doc_type === 'ZERO_BALANCE_CERT' ? -1 : b.doc_type === 'ZERO_BALANCE_CERT' ? 1 : 0
                      );
                      return (
                        <div key={liq.id} style={{ background: '#fff', border: '1px solid #a7f3d0', borderRadius: '12px', padding: '0.7rem 0.9rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', marginBottom: sortedDocs.length ? '0.45rem' : 0 }}>
                            <strong style={{ color: '#065f46' }}>{liq.reference} · RD$ {fmtMoney(liq.approved_amount || liq.requested_amount)}</strong>
                            <span style={{ fontSize: '0.7rem', color: '#047857', fontWeight: 700 }}>
                              Saldo RD$ 0.00{liq.liquidated_at ? ` · ${new Date(liq.liquidated_at).toLocaleDateString('es-DO')}` : ''}
                            </span>
                          </div>
                          {sortedDocs.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                              {sortedDocs.map((d) => (
                                <button
                                  key={d.id}
                                  type="button"
                                  onClick={() => handleOpenDoc(d.id)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    padding: '0.3rem 0.6rem',
                                    borderRadius: '8px',
                                    border: d.doc_type === 'ZERO_BALANCE_CERT' ? '1px solid #16a34a' : '1px solid #cbd5e1',
                                    background: d.doc_type === 'ZERO_BALANCE_CERT' ? '#dcfce7' : '#f8fafc',
                                    color: d.doc_type === 'ZERO_BALANCE_CERT' ? '#166534' : '#334155',
                                    fontSize: '0.7rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                >
                                  <Download size={12} /> {DOC_LABELS[d.doc_type] || d.doc_type}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={resetAndClose}
                style={{ width: '100%', padding: '0.85rem', background: '#0f172a', color: '#ffffff', border: 'none', borderRadius: '12px', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer' }}
              >
                Finalizar consulta
              </button>
            </div>
          )}

          {/* VIEW 3: SIMULATOR (PDF Pág. 3) */}
          {view === 'simulator' && evaluation && simPreview && (
            <div style={{ background: '#ffffff', borderRadius: '18px', border: '1px solid #e2e8f0', padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button type="button" onClick={() => setView('hub')} style={{ background: '#f1f5f9', border: 'none', borderRadius: '8px', padding: '0.4rem', cursor: 'pointer' }}><ArrowLeft size={16} /></button>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900 }}>Personaliza tu préstamo</h3>
              </div>

              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.75rem 1rem', fontSize: '0.8rem', color: '#1e40af', fontWeight: 700 }}>
                Máximo disponible para <strong>{simTermMonths} {simTermMonths === 1 ? 'mes' : 'meses'}</strong>: <strong>RD$ {fmtMoney(simPreview.maxForTerm ?? evaluation.limits.maxLoanCapital)}</strong>
              </div>

              {(simPreview.maxForTerm ?? evaluation.limits.maxLoanCapital) < evaluation.limits.minAmount && (
                <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '12px', padding: '0.7rem 0.9rem', fontSize: '0.78rem', color: '#92400e', fontWeight: 700 }}>
                  Con {simTermMonths} {simTermMonths === 1 ? 'mes' : 'meses'} la cuota superaría el límite salarial permitido. Selecciona un plazo mayor.
                </div>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.35rem', fontSize: '0.84rem', fontWeight: 700 }}>
                  <span>Monto solicitado</span>
                  <span style={{ color: '#1d4ed8', fontWeight: 900 }}>RD$ {fmtMoney(simAmount)}</span>
                </div>
                <input
                  type="range"
                  min={evaluation.limits.minAmount}
                  max={Math.max(evaluation.limits.minAmount, simPreview.maxForTerm ?? evaluation.limits.maxLoanCapital)}
                  step={500}
                  value={simAmount}
                  disabled={(simPreview.maxForTerm ?? evaluation.limits.maxLoanCapital) < evaluation.limits.minAmount}
                  onChange={(e) => setSimAmount(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#1d4ed8' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.35rem' }}>Plazo (meses)</label>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {Array.from({ length: evaluation.limits.maxTermMonths }, (_, i) => i + 1).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSimTermMonths(m)}
                      style={{ flex: '1 1 60px', padding: '0.6rem', borderRadius: '10px', border: simTermMonths === m ? '2px solid #1d4ed8' : '1px solid #cbd5e1', background: simTermMonths === m ? '#eff6ff' : '#ffffff', color: simTermMonths === m ? '#1d4ed8' : '#334155', fontWeight: 800, cursor: 'pointer' }}
                    >
                      {m} {m === 1 ? 'mes' : 'meses'}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '1rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.84rem' }}>
                <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>Monto solicitado</span><strong style={{ color: '#1d4ed8', fontSize: '1rem' }}>RD$ {fmtMoney(simAmount)}</strong></div>
                <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>Plazo</span><strong>{simTermMonths} {simTermMonths === 1 ? 'mes' : 'meses'}</strong></div>
                <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>Interés</span><strong>{simPreview.rate}% mensual</strong></div>
                <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>Frecuencia de pago</span><strong>{simPreview.freq === 'mensual' ? 'Mensual' : 'Quincenal'}</strong></div>
              </div>

              <button
                type="button"
                disabled={busy || (simPreview.maxForTerm ?? evaluation.limits.maxLoanCapital) < evaluation.limits.minAmount}
                onClick={handleCreateDraft}
                style={{ width: '100%', padding: '0.9rem', background: '#1d4ed8', color: '#ffffff', border: 'none', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 800, cursor: busy ? 'wait' : 'pointer', opacity: (busy || (simPreview.maxForTerm ?? evaluation.limits.maxLoanCapital) < evaluation.limits.minAmount) ? 0.5 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
              >
                {busy ? 'Generando expediente...' : <>Siguiente <ArrowRight size={18} /></>}
              </button>
            </div>
          )}

          {/* VIEW 4: EXPEDIENTE (Pre-aprobación: Carta + Cédula | Post-aprobación: Cuotas aprobadas + Firmas OTP) */}
          {view === 'expediente' && currentLoan && checklist && (() => {
            const submissionDone = [
              Boolean(checklist.hasLetter),
              Boolean(checklist.hasIdFront && checklist.hasIdBack)
            ].filter(Boolean).length;
            const signingDone = [
              Boolean(checklist.hasContractSigned),
              Boolean(checklist.hasDeductionAuthSigned)
            ].filter(Boolean).length;
            const totalReqs = 2;
            const doneShown = isReSigningApproved ? signingDone : submissionDone;
            const pctReqs = Math.round((doneShown / totalReqs) * 100);
            const canSubmitDocs = Boolean(checklist.submissionComplete ?? (checklist.hasLetter && checklist.hasIdFront && checklist.hasIdBack));
            return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900 }}>
                    {isReSigningApproved ? 'Condiciones aprobadas y firma de documentos' : 'Completa tu solicitud'}
                  </h3>
                  <span style={{ fontSize: '0.76rem', color: '#64748b' }}>Ref: <strong>{currentLoan.reference}</strong> · RD$ {fmtMoney(currentLoan.approved_amount || currentLoan.requested_amount)}</span>
                </div>
                <button type="button" onClick={() => setView('hub')} style={{ background: '#e2e8f0', border: 'none', borderRadius: '8px', padding: '0.4rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>Volver</button>
              </div>

              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.65rem 0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 800, color: '#1e3a8a', marginBottom: '0.35rem' }}>
                  <span>{isReSigningApproved ? 'Progreso de firmas OTP' : 'Progreso de documentos'}</span>
                  <span>{doneShown} de {totalReqs} {isReSigningApproved ? 'documentos firmados' : 'requisitos completados'}</span>
                </div>
                <div style={{ height: '7px', background: '#dbeafe', borderRadius: '999px', overflow: 'hidden' }}>
                  <div style={{ width: `${pctReqs}%`, height: '100%', background: pctReqs === 100 ? '#16a34a' : '#1d4ed8', transition: 'width 0.3s ease' }} />
                </div>
              </div>

              {isReSigningApproved && (
                <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '14px', padding: '0.9rem 1rem' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#1e3a8a', textTransform: 'uppercase', marginBottom: '0.5rem' }}>
                    Cuotas y condiciones definitivas aprobadas
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem', fontSize: '0.82rem' }}>
                    <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Monto aprobado</span><strong style={{ color: '#1d4ed8' }}>RD$ {fmtMoney(currentLoan.approved_amount || currentLoan.requested_amount)}</strong></div>
                    <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Plazo y cuotas</span><strong>{currentLoan.term_months} meses ({currentLoan.installment_count} cuotas {currentLoan.payment_frequency === 'mensual' ? 'mensuales' : 'quincenales'})</strong></div>
                    <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Cuota {currentLoan.payment_frequency === 'mensual' ? 'mensual' : 'quincenal'}</span><strong style={{ color: '#1d4ed8', fontSize: '0.95rem' }}>RD$ {fmtMoney(currentLoan.installment_amount)}</strong></div>
                    <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Interés</span><strong>{currentLoan.monthly_interest_rate}% mensual</strong></div>
                    <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Total a pagar</span><strong>RD$ {fmtMoney(currentLoan.total_payable)}</strong></div>
                    <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Cuenta destino</span><strong>{currentLoan.bank_name ? `${currentLoan.bank_name} •••• ${currentLoan.bank_account_last4}` : 'Por confirmar'}</strong></div>
                  </div>
                </div>
              )}

              {/* 01 Carta manuscrita (solo antes de aprobación) */}
              {!isReSigningApproved && (
                <div style={{ background: '#ffffff', border: `1px solid ${checklist.hasLetter ? '#86efac' : '#e2e8f0'}`, borderRadius: '14px', padding: '0.9rem 1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                    <strong style={{ fontSize: '0.88rem' }}>01 · Carta manuscrita</strong>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: checklist.hasLetter ? '#16a34a' : '#d97706' }}>{checklist.hasLetter ? '✓ Completa' : 'Pendiente'}</span>
                  </div>
                  <p style={{ margin: '0 0 0.5rem', fontSize: '0.73rem', color: '#64748b' }}>Toma una foto clara de tu carta escrita a mano solicitando el préstamo.</p>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => setCameraDocType('HANDWRITTEN_LETTER')} style={{ padding: '0.5rem 0.8rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}><Camera size={14} /> Cámara</button>
                    <label style={{ padding: '0.5rem 0.8rem', background: '#f1f5f9', color: '#334155', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Upload size={14} /> Subir foto
                      <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handleFilePicked('HANDWRITTEN_LETTER', e)} />
                    </label>
                    {localThumbs.HANDWRITTEN_LETTER && <img src={localThumbs.HANDWRITTEN_LETTER} alt="Carta" style={{ height: '34px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />}
                  </div>
                </div>
              )}

              {/* 02 Cédula ambos lados (solo antes de aprobación) */}
              {!isReSigningApproved && (
                <div style={{ background: '#ffffff', border: `1px solid ${(checklist.hasIdFront && checklist.hasIdBack) ? '#86efac' : '#e2e8f0'}`, borderRadius: '14px', padding: '0.9rem 1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                    <strong style={{ fontSize: '0.88rem' }}>02 · Cédula (ambos lados)</strong>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: (checklist.hasIdFront && checklist.hasIdBack) ? '#16a34a' : '#d97706' }}>{(checklist.hasIdFront && checklist.hasIdBack) ? '✓ Completa' : 'Pendiente'}</span>
                  </div>
                  <p style={{ margin: '0 0 0.5rem', fontSize: '0.73rem', color: '#64748b' }}>Sube una foto legible de la parte frontal y otra del reverso de tu cédula.</p>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                    {[['ID_FRONT', 'Frente', checklist.hasIdFront], ['ID_BACK', 'Reverso', checklist.hasIdBack]].map(([dt, lbl, done]) => (
                      <div key={dt} style={{ background: '#f8fafc', borderRadius: '10px', padding: '0.6rem', border: `1px solid ${done ? '#86efac' : '#e2e8f0'}` }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: 800, marginBottom: '0.4rem', color: done ? '#16a34a' : '#475569' }}>{done ? '✓ ' : ''}{lbl}</div>
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <button type="button" onClick={() => setCameraDocType(dt)} style={{ padding: '0.35rem 0.6rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '7px', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}><Camera size={12} /></button>
                          <label style={{ padding: '0.35rem 0.6rem', background: '#e2e8f0', color: '#334155', borderRadius: '7px', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}>
                            Subir
                            <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handleFilePicked(dt, e)} />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Firmas OTP — visibles al aprobar (APPROVED_RESERVED) */}
              {isReSigningApproved && (
                <>
                  <div style={{ background: '#ffffff', border: `1px solid ${checklist.hasContractSigned ? '#86efac' : '#e2e8f0'}`, borderRadius: '14px', padding: '0.9rem 1rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                      <strong style={{ fontSize: '0.88rem' }}>01 · Contrato de Préstamo</strong>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: checklist.hasContractSigned ? '#16a34a' : '#d97706' }}>{checklist.hasContractSigned ? '✓ Firmado con OTP' : 'Pendiente'}</span>
                    </div>
                    <p style={{ margin: '0 0 0.45rem', fontSize: '0.73rem', color: '#64748b' }}>Lee tu contrato con las condiciones definitivas aprobadas y fírmalo con un código OTP.</p>
                    <button type="button" onClick={() => handleOpenSignModal('CONTRACT')} style={{ padding: '0.5rem 0.85rem', background: checklist.hasContractSigned ? '#f0fdf4' : '#0f172a', color: checklist.hasContractSigned ? '#166534' : '#ffffff', border: checklist.hasContractSigned ? '1px solid #86efac' : 'none', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <ShieldCheck size={14} /> {checklist.hasContractSigned ? 'Ver contrato firmado' : 'Leer y firmar con código OTP'}
                    </button>
                  </div>

                  <div style={{ background: '#ffffff', border: `1px solid ${checklist.hasDeductionAuthSigned ? '#86efac' : '#e2e8f0'}`, borderRadius: '14px', padding: '0.9rem 1rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.2rem' }}>
                      <strong style={{ fontSize: '0.88rem' }}>02 · Autorización de descuento por nómina</strong>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: checklist.hasDeductionAuthSigned ? '#16a34a' : '#d97706' }}>{checklist.hasDeductionAuthSigned ? '✓ Firmado con OTP' : 'Pendiente'}</span>
                    </div>
                    <p style={{ margin: '0 0 0.45rem', fontSize: '0.73rem', color: '#64748b' }}>Autoriza el descuento de tus cuotas aprobadas por nómina con un segundo código OTP.</p>
                    <button type="button" onClick={() => handleOpenSignModal('DEDUCTION_AUTH')} style={{ padding: '0.5rem 0.85rem', background: checklist.hasDeductionAuthSigned ? '#f0fdf4' : '#0f172a', color: checklist.hasDeductionAuthSigned ? '#166534' : '#ffffff', border: checklist.hasDeductionAuthSigned ? '1px solid #86efac' : 'none', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Lock size={14} /> {checklist.hasDeductionAuthSigned ? 'Ver autorización firmada' : 'Leer y firmar con código OTP'}
                    </button>
                  </div>
                </>
              )}

              {isReSigningApproved ? (
                <button
                  type="button"
                  disabled={busy || !checklist.hasContractSigned || !checklist.hasDeductionAuthSigned}
                  onClick={() => handleStartDisbursementOtp(currentLoan)}
                  style={{ width: '100%', padding: '0.9rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 900, cursor: (busy || !checklist.hasContractSigned || !checklist.hasDeductionAuthSigned) ? 'not-allowed' : 'pointer', opacity: (busy || !checklist.hasContractSigned || !checklist.hasDeductionAuthSigned) ? 0.5 : 1 }}
                >
                  {busy ? 'Enviando código...' : 'Autorizar desembolso con código OTP →'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || !canSubmitDocs}
                  onClick={handleSubmitApplication}
                  style={{ width: '100%', padding: '0.9rem', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 900, cursor: (busy || !canSubmitDocs) ? 'not-allowed' : 'pointer', opacity: (busy || !canSubmitDocs) ? 0.5 : 1 }}
                >
                  {busy ? 'Enviando solicitud...' : 'Enviar solicitud'}
                </button>
              )}
            </div>
            );
          })()}

          {/* VIEW 5: SUBMITTED */}
          {view === 'submitted' && currentLoan && (
            <div style={{ background: '#ffffff', borderRadius: '18px', border: '1px solid #e2e8f0', padding: '1.75rem', textAlign: 'center' }}>
              <CheckCircle2 size={54} color="#16a34a" style={{ marginBottom: '0.75rem' }} />
              <h3 style={{ margin: '0 0 0.35rem', fontSize: '1.3rem', fontWeight: 900 }}>Solicitud recibida</h3>
              <p style={{ margin: '0 0 1.1rem', color: '#64748b', fontSize: '0.86rem' }}>Te enviamos un correo con el resumen y el estado actual de tu solicitud.</p>
              <div style={{ background: '#f8fafc', borderRadius: '12px', padding: '1rem', textAlign: 'left', fontSize: '0.85rem', marginBottom: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div><strong>Referencia:</strong> {currentLoan.reference}</div>
                <div><strong>Monto solicitado:</strong> RD$ {fmtMoney(currentLoan.requested_amount)}</div>
                <div><strong>Plazo:</strong> {currentLoan.term_months} {Number(currentLoan.term_months) === 1 ? 'mes' : 'meses'}</div>
                <div><strong>Interés:</strong> {currentLoan.monthly_interest_rate}% mensual</div>
                <div><strong>Frecuencia de pago:</strong> {currentLoan.payment_frequency === 'mensual' ? 'Mensual' : 'Quincenal'}</div>
                <div><strong>Estado:</strong> Pendiente de evaluación</div>
              </div>
              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.9rem 1rem', textAlign: 'left', fontSize: '0.8rem', color: '#1e3a8a', marginBottom: '1.2rem', lineHeight: 1.45 }}>
                <strong style={{ display: 'block', marginBottom: '0.35rem' }}>¿Qué sigue ahora?</strong>
                <div>1. Administración revisará tu solicitud y tus documentos.</div>
                <div>2. Recibirás un correo indicando si fue aprobada, requiere ajuste o fue rechazada.</div>
                <div>3. Si es aprobada, volverás a esta tablet para ver tus cuotas definitivas, firmar tu contrato y autorización de descuento, y autorizar el desembolso con código OTP.</div>
              </div>
              <button type="button" onClick={resetAndClose} style={{ width: '100%', padding: '0.9rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '12px', fontWeight: 800, fontSize: '0.95rem', cursor: 'pointer' }}>
                Finalizar
              </button>
            </div>
          )}

          {/* VIEW 6: DISBURSEMENT OTP (PDF Pág. 7) */}
          {view === 'disbursement_otp' && disbLoan && (
            <div style={{ background: '#ffffff', borderRadius: '18px', border: '1px solid #e2e8f0', padding: '1.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                <button type="button" onClick={() => setView('hub')} style={{ background: '#f1f5f9', border: 'none', borderRadius: '8px', padding: '0.4rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Volver">
                  <ArrowLeft size={16} />
                </button>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900 }}>Autorizar desembolso</h3>
              </div>
              <p style={{ margin: '0 0 1rem', fontSize: '0.83rem', color: '#64748b' }}>
                Enviamos un código de desembolso independiente a <strong>{disbChallenge?.maskedEmail}</strong>. Al confirmar quedará <strong>pendiente de transferencia</strong> (sin deuda activa todavía).
              </p>
              <div style={{ background: '#eff6ff', borderRadius: '12px', padding: '0.85rem 1rem', marginBottom: '1rem', fontSize: '0.85rem' }}>
                <div><strong>Referencia:</strong> {disbLoan.reference}</div>
                <div><strong>Monto a recibir:</strong> RD$ {fmtMoney(disbLoan.approved_amount || disbLoan.requested_amount)}</div>
              </div>
              <form onSubmit={handleConfirmDisbursement} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  autoFocus
                  placeholder="••••••"
                  value={disbOtpCode}
                  onChange={(e) => setDisbOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  style={{ width: '100%', padding: '0.85rem', fontSize: '1.5rem', textAlign: 'center', letterSpacing: '10px', fontWeight: 900, borderRadius: '12px', border: '2px solid #2563eb', boxSizing: 'border-box' }}
                />
                <button type="submit" disabled={busy || disbOtpCode.length !== 6} style={{ width: '100%', padding: '0.9rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '12px', fontWeight: 800, fontSize: '0.95rem', cursor: 'pointer', opacity: (busy || disbOtpCode.length !== 6) ? 0.6 : 1 }}>
                  {busy ? 'Confirmando...' : 'Confirmar y guardar'}
                </button>
                <button type="button" disabled={busy} onClick={() => handleStartDisbursementOtp(disbLoan)} style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', textDecoration: 'underline' }}>
                  Reenviar código de desembolso
                </button>
              </form>
            </div>
          )}

          {/* VIEW 7: DISBURSEMENT DONE */}
          {view === 'disbursement_done' && (
            <div style={{ background: '#ffffff', borderRadius: '18px', border: '1px solid #e2e8f0', padding: '1.75rem', textAlign: 'center' }}>
              <CheckCircle2 size={54} color="#1d4ed8" style={{ marginBottom: '0.75rem' }} />
              <h3 style={{ margin: '0 0 0.35rem', fontSize: '1.25rem', fontWeight: 900 }}>Autorización registrada</h3>
              <p style={{ margin: '0 0 1rem', color: '#475569', fontSize: '0.86rem' }}>
                Te enviamos un correo confirmando tu autorización de desembolso.
              </p>
              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.9rem 1rem', textAlign: 'left', fontSize: '0.8rem', color: '#1e3a8a', marginBottom: '1.2rem', lineHeight: 1.45 }}>
                <strong style={{ display: 'block', marginBottom: '0.35rem' }}>¿Qué sigue ahora?</strong>
                <div>1. Finanzas realizará la transferencia bancaria a tu cuenta registrada.</div>
                <div>2. Recibirás un correo con la confirmación y tu tabla de cuotas apenas se deposite.</div>
                <div>3. Tu préstamo aún no tiene deuda activa hasta que se confirme la transferencia.</div>
              </div>
              <button type="button" onClick={resetAndClose} style={{ width: '100%', padding: '0.9rem', background: '#0f172a', color: '#fff', border: 'none', borderRadius: '12px', fontWeight: 800, fontSize: '0.95rem', cursor: 'pointer' }}>
                Finalizar
              </button>
            </div>
          )}
        </div>

        {/* Nested Modal: Live Camera Capture */}
        {cameraDocType && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 10060, background: 'rgba(0,0,0,0.92)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
            <div style={{ color: '#fff', fontWeight: 800, marginBottom: '0.75rem', fontSize: '0.95rem' }}>
              Capturando: {DOC_LABELS[cameraDocType] || cameraDocType}
            </div>
            <video ref={videoRef} playsInline autoPlay muted style={{ width: '100%', maxWidth: '560px', borderRadius: '14px', border: '2px solid #3b82f6', background: '#000' }} />
            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
              <button type="button" onClick={() => setCameraFacing((f) => f === 'environment' ? 'user' : 'environment')} style={{ padding: '0.75rem 1.1rem', background: '#334155', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <RefreshCw size={15} /> Voltear
              </button>
              <button type="button" onClick={handleCaptureCameraFrame} style={{ padding: '0.75rem 1.6rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 900, cursor: 'pointer' }}>
                📸 Tomar foto
              </button>
              <button type="button" onClick={stopCamera} style={{ padding: '0.75rem 1.1rem', background: '#dc2626', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 700, cursor: 'pointer' }}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Nested Modal: Document Reader + Independent OTP Signing */}
        {signingDocType && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 10060, background: 'rgba(15,23,42,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
            <div style={{ width: '100%', maxWidth: '640px', maxHeight: '90vh', background: '#ffffff', borderRadius: '20px', overflow: 'hidden', display: 'flex', flexDirection: 'column', color: '#0f172a' }}>
              <div style={{ background: '#0f172a', color: '#ffffff', padding: '0.9rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>{signingDocType === 'CONTRACT' ? 'Contrato de Préstamo' : 'Autorización de Descuento por Nómina'}</strong>
                <button type="button" onClick={() => setSigningDocType(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.25rem' }}>
                <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: '0.8rem', lineHeight: 1.5, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1rem', margin: 0, color: '#1e293b' }}>
                  {(signingDocType === 'CONTRACT' ? renderedDocs.contract?.text : renderedDocs.deduction_auth?.text) || 'Cargando documento...'}
                </pre>
              </div>
              <div style={{ padding: '1rem 1.25rem', borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
                {(signingDocType === 'CONTRACT' ? checklist?.hasContractSigned : checklist?.hasDeductionAuthSigned) ? (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <span style={{ color: '#166534', fontWeight: 800, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <CheckCircle2 size={16} color="#16a34a" /> Documento firmado electrónicamente con código OTP
                    </span>
                    <button type="button" onClick={() => setSigningDocType(null)} style={{ padding: '0.55rem 1.1rem', background: '#0f172a', color: '#fff', border: 'none', borderRadius: '9px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}>
                      Cerrar
                    </button>
                  </div>
                ) : !signChallenge ? (
                  <button type="button" disabled={busy} onClick={handleSendSignOtp} style={{ width: '100%', padding: '0.85rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer' }}>
                    {busy ? 'Enviando código...' : `Enviar código OTP para firmar ${signingDocType === 'CONTRACT' ? 'Contrato' : 'Autorización'}`}
                  </button>
                ) : (
                  <form onSubmit={handleVerifySignOtp} style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoFocus
                      placeholder="Código 6 dígitos"
                      value={signOtpCode}
                      onChange={(e) => setSignOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      style={{ flex: '1 1 160px', padding: '0.7rem', fontSize: '1.1rem', textAlign: 'center', letterSpacing: '6px', fontWeight: 900, borderRadius: '10px', border: '2px solid #2563eb' }}
                    />
                    <button type="submit" disabled={busy || signOtpCode.length !== 6} style={{ flex: '1 1 180px', padding: '0.75rem', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 900, cursor: 'pointer', opacity: (busy || signOtpCode.length !== 6) ? 0.6 : 1 }}>
                      {busy ? 'Firmando...' : 'Confirmar y Firmar'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
