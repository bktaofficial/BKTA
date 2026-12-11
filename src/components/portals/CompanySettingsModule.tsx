import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Building2,
  CheckCircle2,
  Eye,
  FileCheck2,
  FileDown,
  FileText,
  Globe,
  History,
  Landmark,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Share2,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useCompanySettings } from '../../context/CompanySettingsContext';
import {
  ARTIST_CATEGORIES,
  COMMON_SKILLS,
  DEFAULT_COMPANY_SETTINGS_PRIVATE,
  DEFAULT_COMPANY_SETTINGS_PUBLIC,
  getActiveCategories,
  getActiveSkills,
  parseCompanyBranches,
  safeTruncate,
  type ArtistProfile,
  type AuditionRecord,
  type CompanyAuditRecord,
  type CompanyBranchInfo,
  type CompanyDocumentCategory,
  type CompanyDocumentRecord,
  type CompanySettingsPrivate,
  type CompanySettingsPublic,
  type CorporateProfileVersionRecord,
  type ProjectAssignmentRecord,
  type ProjectRecord,
  type PublicCastingStatsRecord,
} from '../../types/bkta';
import {
  generateCorporateProfileDocx,
  generateCorporateProfilePdf,
  type CorporateProfileMetrics,
} from '../../utils/corporateProfileGenerator';

interface CompanySettingsModuleProps {
  currentUserUid: string;
  currentUserEmail: string;
  isSuperAdmin: boolean;
  isOwner: boolean;
  isAccountsRole?: boolean;
  isAgencyManager?: boolean;
  artists: ArtistProfile[];
  projects: ProjectRecord[];
  auditions: AuditionRecord[];
  assignments: ProjectAssignmentRecord[];
  productionHousesCount: number;
}

type SettingsCategoryTab =
  | 'branding'
  | 'legal'
  | 'contacts'
  | 'socials'
  | 'addresses'
  | 'banking'
  | 'website_comms'
  | 'catalog'
  | 'documents';

const DOCUMENT_CATEGORIES: { value: CompanyDocumentCategory; label: string }[] = [
  { value: 'ntn', label: 'NTN Certificate' },
  { value: 'sst', label: 'SST / Provincial Tax Document' },
  { value: 'registration', label: 'Registration / SECP Certificate' },
  { value: 'bank', label: 'Bank Account Verification' },
  { value: 'agreement', label: 'Agreement Template' },
  { value: 'letterhead', label: 'Official Letterhead / Brand' },
  { value: 'other', label: 'Other' },
];

function normalizeDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('03') && digits.length === 11) return `92${digits.slice(1)}`;
  if (digits.startsWith('923') && digits.length === 12) return digits;
  return digits || '923112937869';
}

export function CompanySettingsModule({
  currentUserUid,
  currentUserEmail,
  isSuperAdmin,
  isOwner,
  isAccountsRole = false,
  isAgencyManager = false,
  artists,
  projects,
  auditions,
  assignments,
  productionHousesCount,
}: CompanySettingsModuleProps) {
  const { settings: liveSettings } = useCompanySettings();
  const canEditPublic = isSuperAdmin || isOwner;
  const canViewBanking = isSuperAdmin || isOwner || isAccountsRole || isAgencyManager;
  const canEditBanking = isSuperAdmin || isOwner;

  const [activeSection, setActiveSection] = useState<SettingsCategoryTab>('branding');
  const [publicForm, setPublicForm] = useState<CompanySettingsPublic>(liveSettings);
  const [privateForm, setPrivateForm] = useState<CompanySettingsPrivate>(
    DEFAULT_COMPANY_SETTINGS_PRIVATE
  );
  const [documents, setDocuments] = useState<CompanyDocumentRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<CompanyAuditRecord[]>([]);
  const [profileVersions, setProfileVersions] = useState<CorporateProfileVersionRecord[]>([]);
  const [castingStats, setCastingStats] = useState<PublicCastingStatsRecord | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingProfile, setExportingProfile] = useState<'PDF' | 'DOCX' | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Branch input
  const [branchCity, setBranchCity] = useState('');
  const [branchLabel, setBranchLabel] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchPhone, setBranchPhone] = useState('');

  // Document Vault input
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<CompanyDocumentCategory>('ntn');
  const [docUrl, setDocUrl] = useState('');
  const [docFileName, setDocFileName] = useState('');
  const [docMimeType, setDocMimeType] = useState('');
  const [docNotes, setDocNotes] = useState('');

  // Super Admin Catalog (Categories & Skills) editing state
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [editingCatIndex, setEditingCatIndex] = useState<number | null>(null);
  const [editingCatValue, setEditingCatValue] = useState('');
  const [newSkillInput, setNewSkillInput] = useState('');
  const [editingSkillIndex, setEditingSkillIndex] = useState<number | null>(null);
  const [editingSkillValue, setEditingSkillValue] = useState('');

  useEffect(() => {
    setPublicForm(liveSettings);
  }, [liveSettings]);

  const loadGovernanceRecords = useCallback(async () => {
    try {
      const promises: Promise<void>[] = [
        getDoc(doc(db, 'public_stats', 'casting_progress'))
          .then((snap) => {
            if (snap.exists()) setCastingStats(snap.data() as PublicCastingStatsRecord);
          })
          .catch(() => {}),
        getDocs(query(collection(db, 'company_documents'), orderBy('createdAt', 'desc'), limit(40)))
          .then((snap) => {
            setDocuments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as CompanyDocumentRecord) })));
          })
          .catch(() => {}),
        getDocs(
          query(collection(db, 'company_settings_audit'), orderBy('createdAt', 'desc'), limit(40))
        )
          .then((snap) => {
            setAuditLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as CompanyAuditRecord) })));
          })
          .catch(() => {}),
        getDocs(
          query(collection(db, 'corporate_profile_history'), orderBy('createdAt', 'desc'), limit(25))
        )
          .then((snap) => {
            setProfileVersions(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as CorporateProfileVersionRecord) }))
            );
          })
          .catch(() => {}),
      ];

      if (canViewBanking) {
        promises.push(
          getDoc(doc(db, 'company_settings_private', 'banking'))
            .then((snap) => {
              if (snap.exists()) {
                setPrivateForm({
                  ...DEFAULT_COMPANY_SETTINGS_PRIVATE,
                  ...(snap.data() as Partial<CompanySettingsPrivate>),
                });
              }
            })
            .catch(() => {})
        );
      }
      await Promise.all(promises);
    } catch {
      // Handled gracefully
    }
  }, [canViewBanking]);

  useEffect(() => {
    void loadGovernanceRecords();
  }, [loadGovernanceRecords]);

  const changedPublicFields = useMemo(() => {
    const diffs: string[] = [];
    (Object.keys(DEFAULT_COMPANY_SETTINGS_PUBLIC) as (keyof CompanySettingsPublic)[]).forEach(
      (key) => {
        if (key === 'updatedAt' || key === 'updatedAtLabel' || key === 'updatedBy') return;
        const a = JSON.stringify(publicForm[key] ?? '');
        const b = JSON.stringify(liveSettings[key] ?? '');
        if (a !== b) diffs.push(String(key));
      }
    );
    return diffs;
  }, [publicForm, liveSettings]);

  const profileMetrics: CorporateProfileMetrics = useMemo(() => {
    const added2027Plus = Number(castingStats?.total2027Plus) || 0;
    return {
      registeredArtistsCount: artists.length,
      verifiedArtistsCount: artists.filter((a) => a.verificationStatus === 'verified').length,
      totalProjectsCount: projects.length,
      closedProjectsCount: projects.filter((p) => p.status === 'closed').length,
      productionHousesCount,
      auditionsCount: auditions.length,
      assignmentsCount: assignments.length,
      cumulativePlacementsToDate: 11410 + added2027Plus,
      year2025Placements: 2700,
      year2026Placements: 3710 + added2027Plus,
    };
  }, [artists, projects, auditions, assignments, productionHousesCount, castingStats]);

  const parsedBranches = useMemo(
    () => parseCompanyBranches(publicForm.branchesJson),
    [publicForm.branchesJson]
  );

  const catalogCategories = useMemo(() => getActiveCategories(publicForm), [publicForm]);
  const catalogSkills = useMemo(() => getActiveSkills(publicForm), [publicForm]);

  function updateCategoriesCatalog(nextList: string[]) {
    setPublicForm((prev) => ({
      ...prev,
      categoriesListJson: safeTruncate(JSON.stringify(nextList), 4000),
    }));
  }

  function updateSkillsCatalog(nextList: string[]) {
    setPublicForm((prev) => ({
      ...prev,
      skillsListJson: safeTruncate(JSON.stringify(nextList), 4000),
    }));
  }

  function handleAddCategory() {
    const clean = safeTruncate(newCategoryInput, 60);
    if (!clean) return;
    if (catalogCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setErrorMsg(`Category "${clean}" already exists.`);
      return;
    }
    setErrorMsg(null);
    updateCategoriesCatalog([...catalogCategories, clean]);
    setNewCategoryInput('');
  }

  function handleSaveCategoryEdit(idx: number) {
    const clean = safeTruncate(editingCatValue, 60);
    if (!clean) return;
    if (
      catalogCategories.some(
        (c, i) => i !== idx && c.toLowerCase() === clean.toLowerCase()
      )
    ) {
      setErrorMsg(`Category "${clean}" already exists.`);
      return;
    }
    setErrorMsg(null);
    const next = catalogCategories.map((c, i) => (i === idx ? clean : c));
    updateCategoriesCatalog(next);
    setEditingCatIndex(null);
    setEditingCatValue('');
  }

  function handleDeleteCategory(idx: number) {
    if (catalogCategories.length <= 1) {
      setErrorMsg('At least one Talent Category must remain active.');
      return;
    }
    setErrorMsg(null);
    const next = catalogCategories.filter((_, i) => i !== idx);
    updateCategoriesCatalog(next);
    if (editingCatIndex === idx) {
      setEditingCatIndex(null);
      setEditingCatValue('');
    }
  }

  function handleAddSkill() {
    const clean = safeTruncate(newSkillInput, 60);
    if (!clean) return;
    if (catalogSkills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setErrorMsg(`Skill "${clean}" already exists.`);
      return;
    }
    setErrorMsg(null);
    updateSkillsCatalog([...catalogSkills, clean]);
    setNewSkillInput('');
  }

  function handleSaveSkillEdit(idx: number) {
    const clean = safeTruncate(editingSkillValue, 60);
    if (!clean) return;
    if (
      catalogSkills.some(
        (s, i) => i !== idx && s.toLowerCase() === clean.toLowerCase()
      )
    ) {
      setErrorMsg(`Skill "${clean}" already exists.`);
      return;
    }
    setErrorMsg(null);
    const next = catalogSkills.map((s, i) => (i === idx ? clean : s));
    updateSkillsCatalog(next);
    setEditingSkillIndex(null);
    setEditingSkillValue('');
  }

  function handleDeleteSkill(idx: number) {
    if (catalogSkills.length <= 1) {
      setErrorMsg('At least one Skill must remain active.');
      return;
    }
    setErrorMsg(null);
    const next = catalogSkills.filter((_, i) => i !== idx);
    updateSkillsCatalog(next);
    if (editingSkillIndex === idx) {
      setEditingSkillIndex(null);
      setEditingSkillValue('');
    }
  }

  async function writeAuditEntry(
    category: string,
    summary: string,
    changedFields: string[],
    nextSnapshot?: unknown
  ) {
    const changedAtLabel = new Date().toLocaleString('en-PK', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    await addDoc(collection(db, 'company_settings_audit'), {
      category: safeTruncate(category, 80),
      summary: safeTruncate(summary, 300),
      changedByUid: currentUserUid,
      changedByEmail: safeTruncate(currentUserEmail || 'admin@bkta.local', 180),
      changedAtLabel: safeTruncate(changedAtLabel, 60),
      nextJson: safeTruncate(
        JSON.stringify(nextSnapshot ?? { changedFields: changedFields.slice(0, 25) }),
        3800
      ),
      createdAt: serverTimestamp(),
    });
  }

  async function handleSavePublicSettings() {
    if (!canEditPublic) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const updatedAtLabel = new Date().toLocaleString('en-PK', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const nextWhatsAppRaw = normalizeDigits(publicForm.phoneDisplay || publicForm.whatsappRaw);
    try {
      const payload = {
        agencyName: safeTruncate(publicForm.agencyName, 160),
        shortName: safeTruncate(publicForm.shortName, 40),
        tagline: safeTruncate(publicForm.tagline || '', 240),
        foundedYear: Math.min(2100, Math.max(1990, Number(publicForm.foundedYear) || 2022)),
        proprietorName: safeTruncate(publicForm.proprietorName, 120),
        superAdminName: safeTruncate(publicForm.superAdminName || 'Bushra Khan', 120),
        superAdminEmail: safeTruncate(
          publicForm.superAdminEmail || 'bushrakhantalentagency@gmail.com',
          180
        ),
        ntn: safeTruncate(publicForm.ntn, 40),
        sstNumber: safeTruncate(publicForm.sstNumber || '', 60),
        secpOrRegistrationNo: safeTruncate(publicForm.secpOrRegistrationNo || '', 80),
        phoneDisplay: safeTruncate(publicForm.phoneDisplay, 30),
        whatsappRaw: safeTruncate(nextWhatsAppRaw, 24),
        supportEmail: safeTruncate(publicForm.supportEmail || '', 180),
        castingEmail: safeTruncate(publicForm.castingEmail || '', 180),
        accountsEmail: safeTruncate(publicForm.accountsEmail || '', 180),
        careersEmail: safeTruncate(publicForm.careersEmail || '', 180),
        websiteDomain: safeTruncate(publicForm.websiteDomain || '', 140),
        headOfficeAddress: safeTruncate(publicForm.headOfficeAddress, 300),
        karachiStudioHours: safeTruncate(publicForm.karachiStudioHours || '', 160),
        branchesJson: safeTruncate(publicForm.branchesJson || '[]', 2000),
        socialInstagram: safeTruncate(publicForm.socialInstagram || '', 240),
        socialInstagramEnabled: Boolean(publicForm.socialInstagramEnabled),
        socialFacebook: safeTruncate(publicForm.socialFacebook || '', 240),
        socialFacebookEnabled: Boolean(publicForm.socialFacebookEnabled),
        socialYoutube: safeTruncate(publicForm.socialYoutube || '', 240),
        socialYoutubeEnabled: Boolean(publicForm.socialYoutubeEnabled),
        socialTiktok: safeTruncate(publicForm.socialTiktok || '', 240),
        socialTiktokEnabled: Boolean(publicForm.socialTiktokEnabled),
        socialLinkedin: safeTruncate(publicForm.socialLinkedin || '', 240),
        socialLinkedinEnabled: Boolean(publicForm.socialLinkedinEnabled),
        footerCopyright: safeTruncate(publicForm.footerCopyright, 240),
        footerNoticeEn: safeTruncate(publicForm.footerNoticeEn || '', 600),
        footerNoticeUr: safeTruncate(publicForm.footerNoticeUr || '', 600),
        refundPolicySummary: safeTruncate(publicForm.refundPolicySummary || '', 1000),
        privacySummary: safeTruncate(publicForm.privacySummary || '', 1000),
        categoriesListJson: safeTruncate(
          publicForm.categoriesListJson || JSON.stringify(catalogCategories),
          4000
        ),
        skillsListJson: safeTruncate(
          publicForm.skillsListJson || JSON.stringify(catalogSkills),
          4000
        ),
        updatedBy: safeTruncate(currentUserEmail || currentUserUid, 180),
        updatedAtLabel: safeTruncate(updatedAtLabel, 60),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'company_settings', 'public'), payload);
      await writeAuditEntry(
        activeSection,
        `Published Company Settings update (${changedPublicFields.length || 1} field(s))`,
        changedPublicFields.length > 0 ? changedPublicFields : [activeSection]
      );
      setPreviewOpen(false);
      setStatusMsg('Company Settings saved and synchronized live across website, portals & ID card.');
      await loadGovernanceRecords();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Company Settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePrivateBanking(e: FormEvent) {
    e.preventDefault();
    if (!canEditBanking) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const updatedAtLabel = new Date().toLocaleString('en-PK', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    try {
      await setDoc(doc(db, 'company_settings_private', 'banking'), {
        bankName: safeTruncate(privateForm.bankName || '', 120),
        bankAccountTitle: safeTruncate(privateForm.bankAccountTitle || '', 140),
        bankAccountNumber: safeTruncate(privateForm.bankAccountNumber || '', 80),
        bankIban: safeTruncate(privateForm.bankIban || '', 80),
        jazzcashAccountName: safeTruncate(privateForm.jazzcashAccountName || '', 140),
        jazzcashNumber: safeTruncate(privateForm.jazzcashNumber || '', 40),
        jazzcashMerchantNote: safeTruncate(privateForm.jazzcashMerchantNote || '', 240),
        easypaisaAccountName: safeTruncate(privateForm.easypaisaAccountName || '', 140),
        easypaisaNumber: safeTruncate(privateForm.easypaisaNumber || '', 40),
        easypaisaMerchantNote: safeTruncate(privateForm.easypaisaMerchantNote || '', 240),
        internalComplianceNotes: safeTruncate(privateForm.internalComplianceNotes || '', 1000),
        updatedBy: safeTruncate(currentUserEmail || currentUserUid, 180),
        updatedAtLabel: safeTruncate(updatedAtLabel, 60),
        updatedAt: serverTimestamp(),
      });
      await writeAuditEntry(
        'banking',
        'Updated restricted agency banking & merchant account configuration',
        ['company_settings_private/banking']
      );
      setStatusMsg('Private Banking & Wallet settings updated (restricted to authorized finance roles).');
      await loadGovernanceRecords();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Private Banking settings.');
    } finally {
      setSaving(false);
    }
  }

  function handleDocumentFilePick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    if (file.size > 310 * 1024) {
      setErrorMsg(
        'Direct vault upload supports files up to 300 KB. For larger PDFs, paste a secure Google Drive or cloud PDF link.'
      );
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length <= 448000) {
        setDocUrl(reader.result);
        setDocFileName(file.name);
        setDocMimeType(file.type || 'application/octet-stream');
        if (!docTitle.trim()) {
          setDocTitle(file.name.replace(/\.[^.]+$/, ''));
        }
        setStatusMsg(`Attached "${file.name}" (${Math.round(file.size / 1024)} KB) ready to save.`);
      } else {
        setErrorMsg('Encoded file exceeds storage limit. Paste a secure Drive or cloud link instead.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleAddDocument(e: FormEvent) {
    e.preventDefault();
    if (!canEditPublic || !docTitle.trim() || !docUrl.trim()) {
      setErrorMsg('Provide both a Document Title and either an uploaded file or secure link.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const uploadedAtLabel = new Date().toISOString().slice(0, 10);
      const rawUrl = docUrl.trim();
      const guessedFileName =
        docFileName.trim() ||
        (!rawUrl.startsWith('data:')
          ? rawUrl.split('/').filter(Boolean).pop()?.split('?')[0]
          : '') ||
        `${docTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
      await addDoc(collection(db, 'company_documents'), {
        title: safeTruncate(docTitle, 160),
        category: docCategory,
        fileName: safeTruncate(guessedFileName, 180),
        ...(docMimeType ? { mimeType: safeTruncate(docMimeType, 120) } : {}),
        fileUrlOrData: safeTruncate(rawUrl, 449000),
        notes: safeTruncate(docNotes, 500),
        isPublicSafe: false,
        uploadedBy: currentUserUid,
        uploadedByEmail: safeTruncate(currentUserEmail || '', 180),
        uploadedAtLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditEntry('documents', `Added company document: ${docTitle.trim()}`, [docCategory]);
      setDocTitle('');
      setDocUrl('');
      setDocFileName('');
      setDocMimeType('');
      setDocNotes('');
      setStatusMsg('Document added to Company Vault.');
      await loadGovernanceRecords();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'company_documents');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDocument(docRec: CompanyDocumentRecord) {
    if (!canEditPublic || !docRec.id) return;
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'company_documents', docRec.id));
      await writeAuditEntry('documents', `Removed company document: ${docRec.title}`, [
        docRec.category,
      ]);
      setStatusMsg(`Removed "${docRec.title}" from vault.`);
      await loadGovernanceRecords();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `company_documents/${docRec.id}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleExportCorporateProfile(format: 'PDF' | 'DOCX') {
    setExportingProfile(format);
    setErrorMsg(null);
    try {
      const nextVersionNum = profileVersions.length + 1;
      const versionLabel = `v${nextVersionNum}.0`;
      const result =
        format === 'PDF'
          ? await generateCorporateProfilePdf(publicForm, profileMetrics, versionLabel)
          : await generateCorporateProfileDocx(publicForm, profileMetrics, versionLabel);

      await addDoc(collection(db, 'corporate_profile_history'), {
        versionLabel,
        format: format === 'PDF' ? 'pdf' : 'docx',
        agencyName: safeTruncate(publicForm.agencyName, 160),
        settingsUpdatedAtLabel: safeTruncate(publicForm.updatedAtLabel || 'Current', 60),
        generatedAtLabel: safeTruncate(result.generatedAtLabel, 60),
        generatedByEmail: safeTruncate(currentUserEmail || '', 180),
        generatedByUid: currentUserUid,
        metricsSnapshotJson: safeTruncate(JSON.stringify(profileMetrics), 2900),
        createdAt: serverTimestamp(),
      });
      setStatusMsg(
        `Generated ${format} Corporate Business Profile (${versionLabel}) from live Company Settings & Firestore metrics.`
      );
      await loadGovernanceRecords();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to generate ${format} profile.`);
    } finally {
      setExportingProfile(null);
    }
  }

  function handleAddBranch() {
    if (!branchCity.trim() || !branchAddress.trim()) return;
    const item: CompanyBranchInfo = {
      id: `BR-${Date.now().toString(36).toUpperCase()}`,
      city: safeTruncate(branchCity, 60),
      label: safeTruncate(branchLabel || `${branchCity} Desk`, 80),
      address: safeTruncate(branchAddress, 240),
      phone: safeTruncate(branchPhone, 40),
    };
    const next = [...parsedBranches, item];
    setPublicForm((prev) => ({
      ...prev,
      branchesJson: safeTruncate(JSON.stringify(next), 2000),
    }));
    setBranchCity('');
    setBranchLabel('');
    setBranchAddress('');
    setBranchPhone('');
  }

  function handleRemoveBranch(id: string) {
    const next = parsedBranches.filter((b) => b.id !== id);
    setPublicForm((prev) => ({
      ...prev,
      branchesJson: JSON.stringify(next),
    }));
  }

  const tabs: { id: SettingsCategoryTab; label: string; icon: typeof Building2; visible: boolean }[] = [
    { id: 'branding', label: 'Branding & Identity', icon: Building2, visible: true },
    { id: 'legal', label: 'Registration & Legal', icon: ShieldCheck, visible: true },
    { id: 'contacts', label: 'Official Contacts', icon: Phone, visible: true },
    { id: 'socials', label: 'Social Media', icon: Share2, visible: true },
    { id: 'addresses', label: 'Addresses & Offices', icon: MapPin, visible: true },
    { id: 'banking', label: 'Banking (Restricted)', icon: Landmark, visible: canViewBanking },
    { id: 'website_comms', label: 'Website & Comms', icon: Globe, visible: true },
    { id: 'catalog', label: 'Categories & Skills (Super Admin)', icon: Tag, visible: isSuperAdmin },
    { id: 'documents', label: 'Documents Vault', icon: FileText, visible: true },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Corporate Business Profile Export Bar */}
      <div className="bkta-glass border border-[#D4AF37]/35 border-t-2 border-t-[#D4AF37] p-5 sm:p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
            Centralized Agency Master Record · Live Website, ID Card &amp; Portal Sync
          </p>
          <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F3E5AB]">
            Company Settings &amp; Business Profile
          </h3>
          <p className="text-xs text-[#A8A6B3] max-w-3xl">
            Manage official contacts, NTN, copyright, addresses, enabled social links, banking
            accounts and legal documents from one authoritative database record.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={exportingProfile !== null}
            onClick={() => void handleExportCorporateProfile('PDF')}
            className="min-h-[42px] inline-flex items-center gap-2 bkta-gold-gradient text-[#070709] font-bold px-4 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
          >
            <FileDown className="w-4 h-4" />
            {exportingProfile === 'PDF'
              ? 'Generating PDF...'
              : 'Generate Business Profile (PDF)'}
          </button>
          <button
            type="button"
            disabled={exportingProfile !== null}
            onClick={() => void handleExportCorporateProfile('DOCX')}
            className="min-h-[42px] inline-flex items-center gap-2 border border-[#D4AF37] bg-[#111116] text-[#F3E5AB] font-semibold px-4 py-2 text-xs cursor-pointer hover:bg-[#D4AF37]/15 disabled:opacity-60 whitespace-nowrap"
          >
            <FileCheck2 className="w-4 h-4 text-[#D4AF37]" />
            {exportingProfile === 'DOCX'
              ? 'Generating DOCX...'
              : 'Download Profile (DOCX)'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="border border-emerald-500/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="border border-[#E11D48]/60 bg-[#E11D48]/10 px-4 py-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* 8-Category Sub-Navigation */}
      <div className="flex overflow-x-auto sm:flex-wrap gap-2 pb-1">
        {tabs
          .filter((t) => t.visible)
          .map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveSection(t.id)}
                className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeSection === t.id
                    ? 'bkta-gold-gradient text-[#070709] border-[#D4AF37] font-bold'
                    : 'bg-[#111116] text-[#A8A6B3] border-[#D4AF37]/25 hover:border-[#D4AF37] hover:text-[#F7F3E8]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
      </div>

      {/* Category Forms */}
      {activeSection !== 'banking' && activeSection !== 'documents' ? (
        <div className="bkta-glass border border-[#D4AF37]/25 p-5 sm:p-6 space-y-6">
          {activeSection === 'branding' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="block text-[#A8A6B3]">
                Agency Full Name *
                <input
                  disabled={!canEditPublic}
                  value={publicForm.agencyName}
                  onChange={(e) => setPublicForm({ ...publicForm, agencyName: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Short Code / Acronym *
                <input
                  disabled={!canEditPublic}
                  value={publicForm.shortName}
                  onChange={(e) => setPublicForm({ ...publicForm, shortName: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Proprietor / Executive Owner Name *
                <input
                  disabled={!canEditPublic}
                  value={publicForm.proprietorName}
                  onChange={(e) => setPublicForm({ ...publicForm, proprietorName: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Founded Year
                <input
                  disabled={!canEditPublic}
                  type="number"
                  min={1990}
                  max={2100}
                  value={publicForm.foundedYear}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, foundedYear: Number(e.target.value) || 2022 })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="md:col-span-2 block text-[#A8A6B3]">
                Agency Tagline
                <input
                  disabled={!canEditPublic}
                  value={publicForm.tagline || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, tagline: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Super Admin Display Name
                <input
                  disabled={!canEditPublic}
                  value={publicForm.superAdminName || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, superAdminName: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Super Admin Official Email *
                <input
                  disabled={!canEditPublic}
                  type="email"
                  value={publicForm.superAdminEmail}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, superAdminEmail: e.target.value })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
            </div>
          )}

          {activeSection === 'legal' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="block text-[#A8A6B3]">
                NTN Number *
                <input
                  disabled={!canEditPublic}
                  value={publicForm.ntn}
                  onChange={(e) => setPublicForm({ ...publicForm, ntn: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                SST Registration Number
                <input
                  disabled={!canEditPublic}
                  value={publicForm.sstNumber || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, sstNumber: e.target.value })}
                  placeholder="Optional provincial tax reg no."
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                SECP / Chamber Registration Reference
                <input
                  disabled={!canEditPublic}
                  value={publicForm.secpOrRegistrationNo || ''}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, secpOrRegistrationNo: e.target.value })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="md:col-span-2 block text-[#A8A6B3]">
                Footer Copyright Line *
                <input
                  disabled={!canEditPublic}
                  value={publicForm.footerCopyright}
                  onChange={(e) => setPublicForm({ ...publicForm, footerCopyright: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
            </div>
          )}

          {activeSection === 'contacts' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="block text-[#A8A6B3]">
                Official Phone &amp; Business WhatsApp (Display Format) *
                <input
                  disabled={!canEditPublic}
                  value={publicForm.phoneDisplay}
                  onChange={(e) =>
                    setPublicForm({
                      ...publicForm,
                      phoneDisplay: e.target.value,
                      whatsappRaw: normalizeDigits(e.target.value),
                    })
                  }
                  placeholder="+92-311-2937869"
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                WhatsApp API Digits (Auto-Formatted)
                <input
                  disabled={!canEditPublic}
                  value={publicForm.whatsappRaw}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, whatsappRaw: e.target.value.replace(/\D/g, '') })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F3E5AB]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Official Support Email
                <input
                  disabled={!canEditPublic}
                  type="email"
                  value={publicForm.supportEmail || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, supportEmail: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Casting Desk Email
                <input
                  disabled={!canEditPublic}
                  type="email"
                  value={publicForm.castingEmail || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, castingEmail: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Accounts Desk Email
                <input
                  disabled={!canEditPublic}
                  type="email"
                  value={publicForm.accountsEmail || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, accountsEmail: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Careers Email
                <input
                  disabled={!canEditPublic}
                  type="email"
                  value={publicForm.careersEmail || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, careersEmail: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="md:col-span-2 block text-[#A8A6B3]">
                Official Domain
                <input
                  disabled={!canEditPublic}
                  value={publicForm.websiteDomain || ''}
                  onChange={(e) => setPublicForm({ ...publicForm, websiteDomain: e.target.value })}
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm font-mono text-[#F7F3E8]"
                />
              </label>
            </div>
          )}

          {activeSection === 'socials' && (
            <div className="space-y-4 text-xs">
              <p className="text-[#A8A6B3]">
                Enable or disable each official social media channel below. Public footer &amp; Contact
                Us pages only render channels that are enabled with a valid URL.
              </p>
              {(
                [
                  {
                    label: 'Instagram',
                    enabledKey: 'socialInstagramEnabled',
                    urlKey: 'socialInstagram',
                    placeholder: 'https://instagram.com/bktalentagency',
                  },
                  {
                    label: 'Facebook',
                    enabledKey: 'socialFacebookEnabled',
                    urlKey: 'socialFacebook',
                    placeholder: 'https://facebook.com/bktalentagency',
                  },
                  {
                    label: 'YouTube',
                    enabledKey: 'socialYoutubeEnabled',
                    urlKey: 'socialYoutube',
                    placeholder: 'https://youtube.com/@bktalentagency',
                  },
                  {
                    label: 'TikTok',
                    enabledKey: 'socialTiktokEnabled',
                    urlKey: 'socialTiktok',
                    placeholder: 'https://tiktok.com/@bktalentagency',
                  },
                  {
                    label: 'LinkedIn',
                    enabledKey: 'socialLinkedinEnabled',
                    urlKey: 'socialLinkedin',
                    placeholder: 'https://linkedin.com/company/bkta',
                  },
                ] as const
              ).map((soc) => {
                const enabled = Boolean(publicForm[soc.enabledKey]);
                return (
                  <div
                    key={soc.label}
                    className="bg-[#070709] border border-[#D4AF37]/25 p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                  >
                    <label className="sm:col-span-3 inline-flex items-center gap-2 font-semibold text-[#F7F3E8] cursor-pointer">
                      <input
                        disabled={!canEditPublic}
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) =>
                          setPublicForm({ ...publicForm, [soc.enabledKey]: e.target.checked })
                        }
                        className="accent-[#D4AF37]"
                      />
                      {soc.label}
                    </label>
                    <input
                      disabled={!canEditPublic}
                      type="url"
                      value={(publicForm[soc.urlKey] as string) || ''}
                      onChange={(e) =>
                        setPublicForm({ ...publicForm, [soc.urlKey]: e.target.value })
                      }
                      placeholder={soc.placeholder}
                      className="sm:col-span-9 bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                    />
                  </div>
                );
              })}
            </div>
          )}

          {activeSection === 'addresses' && (
            <div className="space-y-5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="md:col-span-2 block text-[#A8A6B3]">
                  Head Office Address (Synced Everywhere) *
                  <input
                    disabled={!canEditPublic}
                    value={publicForm.headOfficeAddress}
                    onChange={(e) =>
                      setPublicForm({ ...publicForm, headOfficeAddress: e.target.value })
                    }
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                  />
                </label>
                <label className="md:col-span-2 block text-[#A8A6B3]">
                  Karachi Studio Audition Hours
                  <input
                    disabled={!canEditPublic}
                    value={publicForm.karachiStudioHours || ''}
                    onChange={(e) =>
                      setPublicForm({ ...publicForm, karachiStudioHours: e.target.value })
                    }
                    className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                  />
                </label>
              </div>

              <div className="border-t border-[#D4AF37]/20 pt-4 space-y-3">
                <div className="font-semibold text-[#F3E5AB]">Regional / Branch Desks</div>
                {parsedBranches.map((br) => (
                  <div
                    key={br.id}
                    className="bg-[#070709] border border-[#D4AF37]/25 p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-[#F7F3E8]">
                        {br.city} — {br.label}
                      </div>
                      <div className="text-[#A8A6B3]">{br.address}</div>
                      {br.phone && <div className="font-mono text-[#D4AF37]">{br.phone}</div>}
                    </div>
                    {canEditPublic && (
                      <button
                        type="button"
                        onClick={() => handleRemoveBranch(br.id)}
                        className="text-rose-300 hover:text-rose-200 p-1.5 cursor-pointer"
                        aria-label={`Remove branch ${br.label}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}

                {canEditPublic && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2">
                    <input
                      value={branchCity}
                      onChange={(e) => setBranchCity(e.target.value)}
                      placeholder="City (e.g. Lahore)"
                      className="sm:col-span-2 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                    />
                    <input
                      value={branchLabel}
                      onChange={(e) => setBranchLabel(e.target.value)}
                      placeholder="Desk Name"
                      className="sm:col-span-3 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                    />
                    <input
                      value={branchAddress}
                      onChange={(e) => setBranchAddress(e.target.value)}
                      placeholder="Full Office Address"
                      className="sm:col-span-4 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                    />
                    <input
                      value={branchPhone}
                      onChange={(e) => setBranchPhone(e.target.value)}
                      placeholder="Phone"
                      className="sm:col-span-2 bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-xs font-mono text-[#F7F3E8]"
                    />
                    <button
                      type="button"
                      onClick={handleAddBranch}
                      className="sm:col-span-1 border border-[#D4AF37]/50 text-[#F3E5AB] px-3 py-2 text-xs inline-flex items-center justify-center cursor-pointer hover:bg-[#D4AF37]/15"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSection === 'website_comms' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="md:col-span-2 block text-[#A8A6B3]">
                Official English Footer &amp; Policy Notice
                <textarea
                  disabled={!canEditPublic}
                  rows={3}
                  maxLength={600}
                  value={publicForm.footerNoticeEn || ''}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, footerNoticeEn: e.target.value })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="md:col-span-2 block text-[#A8A6B3]">
                Official Urdu Compliance Notice
                <textarea
                  disabled={!canEditPublic}
                  dir="rtl"
                  rows={3}
                  maxLength={600}
                  value={publicForm.footerNoticeUr || ''}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, footerNoticeUr: e.target.value })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Refund Policy Summary
                <textarea
                  disabled={!canEditPublic}
                  rows={3}
                  maxLength={1000}
                  value={publicForm.refundPolicySummary || ''}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, refundPolicySummary: e.target.value })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Privacy Summary
                <textarea
                  disabled={!canEditPublic}
                  rows={3}
                  maxLength={1000}
                  value={publicForm.privacySummary || ''}
                  onChange={(e) =>
                    setPublicForm({ ...publicForm, privacySummary: e.target.value })
                  }
                  className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2.5 text-sm text-[#F7F3E8]"
                />
              </label>
              <div className="md:col-span-2 bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-1.5">
                <div className="font-semibold text-[#F3E5AB]">Live Website &amp; App Synchronization</div>
                <p className="text-[#A8A6B3]">
                  Last Published:{' '}
                  <span className="font-mono text-[#F7F3E8]">
                    {liveSettings.updatedAtLabel || 'Canonical Seed'}
                  </span>{' '}
                  {liveSettings.updatedBy ? `by ${liveSettings.updatedBy}` : ''}
                </p>
                <p className="text-[#A8A6B3]">
                  WhatsApp Support URL:{' '}
                  <span className="font-mono text-emerald-400">
                    https://wa.me/{normalizeDigits(publicForm.phoneDisplay)}
                  </span>
                </p>
              </div>
            </div>
          )}

          {activeSection === 'catalog' && isSuperAdmin && (
            <div className="space-y-6 text-xs">
              <div className="border border-[#D4AF37]/40 bg-[#070709] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#F3E5AB] text-sm">
                    Super Admin Master Catalog: Talent Categories &amp; Skills
                  </div>
                  <p className="text-[#A8A6B3] mt-0.5">
                    Add, rename, or remove Categories and Skills here. Click{' '}
                    <strong className="text-[#F3E5AB]">&ldquo;Save &amp; Publish Live&rdquo;</strong>{' '}
                    below to sync changes across Artist Registration, Artist Portal, Staff Casting
                    Filters, and the Production Casting Directory.
                  </p>
                </div>
                <span className="font-mono text-[11px] uppercase px-2.5 py-1 border border-[#D4AF37]/50 text-[#D4AF37] shrink-0">
                  Super Admin Exclusive
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Talent Categories Manager */}
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display text-xl font-bold text-[#F3E5AB]">
                        Talent Categories ({catalogCategories.length})
                      </h4>
                      <p className="text-[11px] text-[#A8A6B3]">
                        Shown during artist signup, profile editing, and casting filters.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateCategoriesCatalog([...ARTIST_CATEGORIES])}
                      className="inline-flex items-center gap-1 border border-[#D4AF37]/30 px-2.5 py-1 text-[11px] text-[#A8A6B3] hover:text-[#F3E5AB] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset Defaults
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      value={newCategoryInput}
                      onChange={(e) => setNewCategoryInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCategory();
                        }
                      }}
                      maxLength={60}
                      placeholder="Add new category (e.g. Stunt Performer)"
                      className="flex-1 bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                    />
                    <button
                      type="button"
                      onClick={handleAddCategory}
                      className="bkta-gold-gradient text-[#070709] font-bold px-3.5 py-2 text-xs inline-flex items-center gap-1 cursor-pointer hover:brightness-110 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>

                  <div className="divide-y divide-[#D4AF37]/15 max-h-96 overflow-y-auto pr-1">
                    {catalogCategories.map((cat, idx) => {
                      const isEditing = editingCatIndex === idx;
                      return (
                        <div
                          key={`${cat}-${idx}`}
                          className="py-2.5 flex items-center justify-between gap-2"
                        >
                          {isEditing ? (
                            <div className="flex-1 flex items-center gap-2">
                              <input
                                value={editingCatValue}
                                onChange={(e) => setEditingCatValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveCategoryEdit(idx);
                                  }
                                }}
                                maxLength={60}
                                className="flex-1 bg-[#111116] border border-[#D4AF37] px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveCategoryEdit(idx)}
                                className="bg-emerald-500 text-[#070709] font-bold px-2.5 py-1.5 text-[11px] cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCatIndex(null);
                                  setEditingCatValue('');
                                }}
                                className="border border-[#D4AF37]/30 px-2 py-1.5 text-[11px] text-[#A8A6B3] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="text-[#F7F3E8] font-medium truncate">
                                {idx + 1}. {cat}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCatIndex(idx);
                                    setEditingCatValue(cat);
                                  }}
                                  className="border border-[#D4AF37]/35 px-2.5 py-1 text-[11px] text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCategory(idx)}
                                  aria-label={`Delete category ${cat}`}
                                  className="border border-rose-500/40 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/30 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Skills & Talents Manager */}
                <div className="bg-[#070709] border border-[#D4AF37]/25 p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display text-xl font-bold text-[#F3E5AB]">
                        Skills &amp; Talents ({catalogSkills.length})
                      </h4>
                      <p className="text-[11px] text-[#A8A6B3]">
                        Shown in Artist Profile skills, Staff Editor, and Casting Directory.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateSkillsCatalog([...COMMON_SKILLS])}
                      className="inline-flex items-center gap-1 border border-[#D4AF37]/30 px-2.5 py-1 text-[11px] text-[#A8A6B3] hover:text-[#F3E5AB] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset Defaults
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      value={newSkillInput}
                      onChange={(e) => setNewSkillInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSkill();
                        }
                      }}
                      maxLength={60}
                      placeholder="Add new skill (e.g. Sword Fighting)"
                      className="flex-1 bg-[#111116] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F7F3E8]"
                    />
                    <button
                      type="button"
                      onClick={handleAddSkill}
                      className="bkta-gold-gradient text-[#070709] font-bold px-3.5 py-2 text-xs inline-flex items-center gap-1 cursor-pointer hover:brightness-110 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>

                  <div className="divide-y divide-[#D4AF37]/15 max-h-96 overflow-y-auto pr-1">
                    {catalogSkills.map((skill, idx) => {
                      const isEditing = editingSkillIndex === idx;
                      return (
                        <div
                          key={`${skill}-${idx}`}
                          className="py-2.5 flex items-center justify-between gap-2"
                        >
                          {isEditing ? (
                            <div className="flex-1 flex items-center gap-2">
                              <input
                                value={editingSkillValue}
                                onChange={(e) => setEditingSkillValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveSkillEdit(idx);
                                  }
                                }}
                                maxLength={60}
                                className="flex-1 bg-[#111116] border border-[#D4AF37] px-2.5 py-1.5 text-xs text-[#F7F3E8]"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveSkillEdit(idx)}
                                className="bg-emerald-500 text-[#070709] font-bold px-2.5 py-1.5 text-[11px] cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSkillIndex(null);
                                  setEditingSkillValue('');
                                }}
                                className="border border-[#D4AF37]/30 px-2 py-1.5 text-[11px] text-[#A8A6B3] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="text-[#F7F3E8] font-medium truncate">
                                {idx + 1}. {skill}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingSkillIndex(idx);
                                    setEditingSkillValue(skill);
                                  }}
                                  className="border border-[#D4AF37]/35 px-2.5 py-1 text-[11px] text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSkill(idx)}
                                  aria-label={`Delete skill ${skill}`}
                                  className="border border-rose-500/40 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/30 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {canEditPublic && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D4AF37]/20 pt-4">
              <div className="text-xs text-[#A8A6B3]">
                {changedPublicFields.length > 0
                  ? `${changedPublicFields.length} unsaved change(s) ready for preview.`
                  : 'All fields match published database record.'}
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => setPublicForm(liveSettings)}
                  className="min-h-[42px] border border-[#D4AF37]/30 px-4 py-2 text-xs text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
                >
                  Cancel / Reset
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 border border-[#D4AF37] bg-[#111116] px-4 py-2 text-xs font-semibold text-[#F3E5AB] hover:bg-[#D4AF37]/15 cursor-pointer"
                >
                  <Eye className="w-4 h-4" /> Preview Before Publish
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSavePublicSettings()}
                  className="min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-60"
                >
                  {saving ? 'Publishing...' : 'Save & Publish Live'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : activeSection === 'banking' ? (
        <form
          onSubmit={handleSavePrivateBanking}
          className="bkta-glass border border-[#D4AF37]/30 p-5 sm:p-6 space-y-5 text-xs"
        >
          <div className="border border-amber-500/40 bg-amber-950/30 p-3.5 text-amber-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 text-[#D4AF37]" />
            <span>
              Strictly Restricted Banking Vault: IBAN and account numbers saved here stay isolated in
              private admin storage and are never exposed on public pages or Corporate Profile exports.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block text-[#A8A6B3]">
              Official Bank Name
              <input
                disabled={!canEditBanking}
                value={privateForm.bankName || ''}
                onChange={(e) => setPrivateForm({ ...privateForm, bankName: e.target.value })}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Bank Account Title
              <input
                disabled={!canEditBanking}
                value={privateForm.bankAccountTitle || ''}
                onChange={(e) =>
                  setPrivateForm({ ...privateForm, bankAccountTitle: e.target.value })
                }
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Bank Account Number
              <input
                disabled={!canEditBanking}
                value={privateForm.bankAccountNumber || ''}
                onChange={(e) =>
                  setPrivateForm({ ...privateForm, bankAccountNumber: e.target.value })
                }
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Bank IBAN
              <input
                disabled={!canEditBanking}
                value={privateForm.bankIban || ''}
                onChange={(e) => setPrivateForm({ ...privateForm, bankIban: e.target.value })}
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
              />
            </label>

            <label className="block text-[#A8A6B3]">
              Easypaisa Account Title
              <input
                disabled={!canEditBanking}
                value={privateForm.easypaisaAccountName || ''}
                onChange={(e) =>
                  setPrivateForm({ ...privateForm, easypaisaAccountName: e.target.value })
                }
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              Easypaisa Wallet Mobile
              <input
                disabled={!canEditBanking}
                value={privateForm.easypaisaNumber || ''}
                onChange={(e) =>
                  setPrivateForm({ ...privateForm, easypaisaNumber: e.target.value })
                }
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
              />
            </label>

            <label className="block text-[#A8A6B3]">
              JazzCash Account Title
              <input
                disabled={!canEditBanking}
                value={privateForm.jazzcashAccountName || ''}
                onChange={(e) =>
                  setPrivateForm({ ...privateForm, jazzcashAccountName: e.target.value })
                }
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
            <label className="block text-[#A8A6B3]">
              JazzCash Wallet Mobile
              <input
                disabled={!canEditBanking}
                value={privateForm.jazzcashNumber || ''}
                onChange={(e) =>
                  setPrivateForm({ ...privateForm, jazzcashNumber: e.target.value })
                }
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm font-mono text-[#F7F3E8]"
              />
            </label>
            <label className="md:col-span-2 block text-[#A8A6B3]">
              Internal Compliance &amp; Payout Verification Notes
              <input
                disabled={!canEditBanking}
                value={privateForm.internalComplianceNotes || ''}
                onChange={(e) =>
                  setPrivateForm({ ...privateForm, internalComplianceNotes: e.target.value })
                }
                className="mt-1.5 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
              />
            </label>
          </div>

          {canEditBanking && (
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-6 py-2 text-xs cursor-pointer hover:brightness-110 disabled:opacity-60"
            >
              {saving ? 'Saving Banking Vault...' : 'Save Private Banking Config'}
            </button>
          )}
        </form>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {canEditPublic && (
            <form
              onSubmit={handleAddDocument}
              className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-4 h-fit"
            >
              <h4 className="font-display text-2xl font-bold text-[#F7F3E8]">
                Add Company Document
              </h4>
              <label className="block text-[#A8A6B3]">
                Document Title *
                <input
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="e.g. FBR NTN Certificate (K642021-6)"
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
                />
              </label>
              <label className="block text-[#A8A6B3]">
                Category *
                <select
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value as CompanyDocumentCategory)}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
                >
                  {DOCUMENT_CATEGORIES.map((cat) => (
                    <option key={cat.value} value={cat.value}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[#A8A6B3]">
                Upload Document File (PDF / Image / Word, up to 300 KB) or Paste Secure Link *
                <div className="mt-1.5 space-y-2">
                  <label className="inline-flex items-center gap-2 border border-[#D4AF37]/40 bg-[#070709] px-3 py-2 text-xs text-[#F3E5AB] hover:border-[#D4AF37] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>{docFileName ? `Attached: ${docFileName}` : 'Choose Local File'}</span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                      onChange={handleDocumentFilePick}
                      className="sr-only"
                    />
                  </label>
                  <input
                    required
                    value={docUrl.startsWith('data:') ? '' : docUrl}
                    onChange={(e) => {
                      setDocFileName('');
                      setDocMimeType('');
                      setDocUrl(e.target.value);
                    }}
                    placeholder={
                      docUrl.startsWith('data:')
                        ? `Ready to archive uploaded file: ${docFileName || 'Document'}`
                        : 'Or paste Drive / Cloud PDF URL (https://...)'
                    }
                    className="w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
                  />
                </div>
              </label>
              <label className="block text-[#A8A6B3]">
                Notes
                <input
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  className="mt-1 w-full bg-[#070709] border border-[#D4AF37]/30 px-3 py-2 text-sm text-[#F7F3E8]"
                />
              </label>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110"
              >
                Save to Company Vault
              </button>
            </form>
          )}

          <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
            <h4 className="font-display text-2xl font-bold text-[#F7F3E8]">
              Stored Company Documents ({documents.length})
            </h4>
            {documents.length === 0 ? (
              <p className="text-[#A8A6B3]">No documents archived in vault yet.</p>
            ) : (
              <div className="divide-y divide-[#D4AF37]/20">
                {documents.map((d) => (
                  <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F7F3E8] truncate">{d.title}</div>
                      <div className="text-[#D4AF37] font-mono text-[11px]">
                        {d.category.toUpperCase()} · {d.uploadedAtLabel || 'Archived'}
                      </div>
                      {d.notes && <div className="text-[#A8A6B3] truncate">{d.notes}</div>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={d.fileUrlOrData}
                        download={d.fileUrlOrData.startsWith('data:') ? d.fileName : undefined}
                        target={d.fileUrlOrData.startsWith('data:') ? undefined : '_blank'}
                        rel="noopener noreferrer"
                        className="border border-[#D4AF37]/40 px-3 py-1.5 text-[#F3E5AB] hover:border-[#D4AF37]"
                      >
                        {d.fileUrlOrData.startsWith('data:') ? 'Download' : 'Open'}
                      </a>
                      {canEditPublic && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDocument(d)}
                          className="text-rose-300 hover:text-rose-200 p-1.5 cursor-pointer"
                          aria-label={`Delete ${d.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Version History & Immutable Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
          <div className="font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
            <FileCheck2 className="w-4 h-4 text-[#D4AF37]" /> Corporate Profile Export History (
            {profileVersions.length})
          </div>
          {profileVersions.length === 0 ? (
            <p className="text-[#A8A6B3]">
              Generate a PDF or DOCX Business Profile above to record versioned snapshots.
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {profileVersions.map((v) => (
                <div
                  key={v.id}
                  className="bg-[#070709] border border-[#D4AF37]/20 p-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono text-[#F3E5AB] font-bold">
                      {v.versionLabel} · {v.format.toUpperCase()}
                    </div>
                    <div className="text-[#A8A6B3] text-[11px]">
                      Settings: {v.settingsUpdatedAtLabel || 'Current'} · By{' '}
                      {v.generatedByEmail || v.generatedByUid}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[#A8A6B3] shrink-0">
                    {v.generatedAtLabel}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bkta-glass border border-[#D4AF37]/25 p-5 space-y-3">
          <div className="font-semibold text-[#F3E5AB] inline-flex items-center gap-1.5">
            <History className="w-4 h-4 text-[#D4AF37]" /> Company Settings Audit Trail (
            {auditLogs.length})
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-[#A8A6B3]">No company settings modifications logged yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {auditLogs.map((a) => (
                <div key={a.id} className="bg-[#070709] border border-[#D4AF37]/20 p-2.5 space-y-0.5">
                  <div className="flex justify-between font-mono text-[11px] text-[#D4AF37]">
                    <span>{a.category.toUpperCase()}</span>
                    <span>{a.changedAtLabel}</span>
                  </div>
                  <div className="text-[#F7F3E8]">{a.summary}</div>
                  <div className="text-[11px] text-[#A8A6B3]">
                    Actor: {a.changedByEmail || a.changedByUid}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live Preview Before Publish Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#070709]/90 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-2xl w-full bkta-glass border-2 border-[#D4AF37] p-6 space-y-5 relative">
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              aria-label="Close preview"
              className="absolute right-3 top-3 text-[#A8A6B3] hover:text-[#F7F3E8] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
                Live Preview Before Publish
              </p>
              <h4 className="font-display text-2xl font-bold text-[#F3E5AB]">
                Confirm Global BKTA Business Profile Sync
              </h4>
            </div>
            <div className="bg-[#070709] border border-[#D4AF37]/30 p-4 text-xs space-y-2">
              <div>
                <span className="text-[#A8A6B3]">Agency Name:</span>{' '}
                <strong className="text-[#F7F3E8]">{publicForm.agencyName}</strong>
              </div>
              <div>
                <span className="text-[#A8A6B3]">Official Phone &amp; WhatsApp:</span>{' '}
                <span className="font-mono text-[#F3E5AB]">{publicForm.phoneDisplay}</span>
              </div>
              <div>
                <span className="text-[#A8A6B3]">Head Office:</span>{' '}
                <span className="text-[#F7F3E8]">{publicForm.headOfficeAddress}</span>
              </div>
              <div>
                <span className="text-[#A8A6B3]">NTN No:</span>{' '}
                <span className="font-mono text-[#F7F3E8]">{publicForm.ntn}</span>
              </div>
              <div>
                <span className="text-[#A8A6B3]">Footer Copyright:</span>{' '}
                <span className="text-[#F7F3E8]">{publicForm.footerCopyright}</span>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="border border-[#D4AF37]/30 px-4 py-2 text-xs text-[#A8A6B3] cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePublicSettings()}
                className="bkta-gold-gradient text-[#070709] font-bold px-5 py-2 text-xs cursor-pointer hover:brightness-110"
              >
                {saving ? 'Publishing...' : 'Confirm & Publish Globally'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
