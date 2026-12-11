import { collection, deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { ExperienceTier, GrowthTier, StaffRoleType, VerificationStatus } from '../types/bkta';

interface TestArtistBlueprint {
  id: string;
  code: string;
  fullName: string;
  fatherOrHusbandName: string;
  city: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  categories: string[];
  dialogueType: 'Talky' | 'Mute' | 'Both';
  experienceTier: ExperienceTier;
  growthTier: GrowthTier;
  skills: string[];
  performanceTags: string[];
  languages: string[];
  rating: number;
  shootsCompleted: number;
  verificationStatus: VerificationStatus;
  registrationFeeStatus: 'unpaid' | 'pending_confirmation' | 'paid';
  paymentMethod: 'JazzCash' | 'Easypaisa' | 'Cash';
  registrationFeeAmount: number;
  auditionDate: string;
  headline: string;
  bio: string;
  bgTone: string;
  monogram: string;
}

function buildPortraitSvgDataUrl(monogram: string, bgHex: string, subtitle: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 380'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='${bgHex}'/><stop offset='100%' stop-color='#070709'/></linearGradient></defs><rect width='320' height='380' fill='url(#g)'/><circle cx='160' cy='125' r='56' fill='#D4AF37' fill-opacity='0.22' stroke='#D4AF37' stroke-width='2'/><path d='M78 310 C78 232 242 232 242 310' fill='#D4AF37' fill-opacity='0.18' stroke='#D4AF37' stroke-width='2'/><text x='160' y='138' text-anchor='middle' font-family='Georgia,serif' font-size='36' font-weight='bold' fill='#F3E5AB'>${monogram}</text><text x='160' y='345' text-anchor='middle' font-family='monospace' font-size='13' fill='#D4AF37'>${subtitle}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const TEST_ARTISTS: TestArtistBlueprint[] = [
  {
    id: 'TEST-ARTIST-01',
    code: 'BKTA-2026-99001',
    fullName: 'Mehwish Tariq (Test)',
    fatherOrHusbandName: 'Tariq Mahmood',
    city: 'Karachi',
    age: 24,
    gender: 'Female',
    categories: ['Artist / Actress', 'Model'],
    dialogueType: 'Talky',
    experienceTier: 'Senior',
    growthTier: 'Featured',
    skills: ['Urdu Dialogue', 'Emotional Scenes', 'TVC Expression'],
    performanceTags: ['Lead Potential', 'Commercial Model', 'Emotional Drama'],
    languages: ['Urdu', 'English', 'Punjabi'],
    rating: 4.9,
    shootsCompleted: 14,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'Easypaisa',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-18',
    headline: 'Lead Drama Actress & National TVC Commercial Talent',
    bio: 'Screen-tested television actress with 14 completed shoots across Karachi serials and telecom campaigns.',
    bgTone: '#1b1426',
    monogram: 'MT',
  },
  {
    id: 'TEST-ARTIST-02',
    code: 'BKTA-2026-99002',
    fullName: 'Hamza Qureshi (Test)',
    fatherOrHusbandName: 'Salman Qureshi',
    city: 'Karachi',
    age: 27,
    gender: 'Male',
    categories: ['Artist / Actor', 'Host'],
    dialogueType: 'Talky',
    experienceTier: 'Senior',
    growthTier: 'Established',
    skills: ['Improvisation', 'Action', 'Hosting'],
    performanceTags: ['Action Stunts', 'Host / Anchor', 'Supporting Lead'],
    languages: ['Urdu', 'English'],
    rating: 4.8,
    shootsCompleted: 11,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'JazzCash',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-19',
    headline: 'Antagonist, Action Supporting & Live Show Host',
    bio: 'Dynamic supporting actor and event host experienced in prime-time thrillers and brand activations.',
    bgTone: '#161b24',
    monogram: 'HQ',
  },
  {
    id: 'TEST-ARTIST-03',
    code: 'BKTA-2026-99003',
    fullName: 'Zoya Siddiqui (Test)',
    fatherOrHusbandName: 'Kamran Siddiqui',
    city: 'Lahore',
    age: 22,
    gender: 'Female',
    categories: ['Model', 'Dancer'],
    dialogueType: 'Both',
    experienceTier: 'Fresh',
    growthTier: 'Rising',
    skills: ['Ramp Walk', 'Fashion Posing', 'Dancing'],
    performanceTags: ['Commercial Model', 'Fashion Editorial', 'Dance / Choreography'],
    languages: ['Urdu', 'English', 'Punjabi'],
    rating: 4.7,
    shootsCompleted: 5,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'Cash',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-20',
    headline: 'Fashion Print Model & Music Video Performer',
    bio: 'Expressive commercial print model and contemporary music video performer based in Lahore.',
    bgTone: '#23171d',
    monogram: 'ZS',
  },
  {
    id: 'TEST-ARTIST-04',
    code: 'BKTA-2026-99004',
    fullName: 'Bilal Raza (Test)',
    fatherOrHusbandName: 'Abdul Raza',
    city: 'Islamabad',
    age: 31,
    gender: 'Male',
    categories: ['Voice Artist', 'Artist / Actor'],
    dialogueType: 'Talky',
    experienceTier: 'Senior',
    growthTier: 'Featured',
    skills: ['Dubbing', 'Urdu Poetry', 'Character Voice'],
    performanceTags: ['Voiceover', 'Corporate / Executive', 'Comedy Timing'],
    languages: ['Urdu', 'English', 'Pashto'],
    rating: 4.9,
    shootsCompleted: 18,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'Easypaisa',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-21',
    headline: 'Bilingual Voiceover Specialist & Character Actor',
    bio: 'Studio-trained voice actor for documentaries, TVCs and corporate executive roles.',
    bgTone: '#141e1c',
    monogram: 'BR',
  },
  {
    id: 'TEST-ARTIST-05',
    code: 'BKTA-2026-99005',
    fullName: 'Sana Farooq (Test)',
    fatherOrHusbandName: 'Farooq Ahmed',
    city: 'Karachi',
    age: 29,
    gender: 'Female',
    categories: ['Artist / Actress'],
    dialogueType: 'Talky',
    experienceTier: 'Senior',
    growthTier: 'Established',
    skills: ['Drama Dialogue', 'Classical Emotion', 'Continuity'],
    performanceTags: ['Emotional Drama', 'Supporting Lead', 'Character Artist'],
    languages: ['Urdu', 'Sindhi'],
    rating: 4.6,
    shootsCompleted: 9,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'JazzCash',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-22',
    headline: 'Supporting Drama Actress & Character Performer',
    bio: 'Dependable serial actress adept at emotional family dramas and multi-episode continuity.',
    bgTone: '#1c1812',
    monogram: 'SF',
  },
  {
    id: 'TEST-ARTIST-06',
    code: 'BKTA-2026-99006',
    fullName: 'Fawad Mansoor (Test)',
    fatherOrHusbandName: 'Mansoor Ali',
    city: 'Karachi',
    age: 35,
    gender: 'Male',
    categories: ['Character Artist', 'Background Extra'],
    dialogueType: 'Both',
    experienceTier: 'Fresh',
    growthTier: 'Established',
    skills: ['Executive Suit', 'Driving', 'Crowd Discipline'],
    performanceTags: ['Corporate / Executive', 'Extra / Atmosphere'],
    languages: ['Urdu', 'English'],
    rating: 4.5,
    shootsCompleted: 8,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'Cash',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-23',
    headline: 'Executive / Doctor / Corporate Officer Role Specialist',
    bio: 'Punctual character performer frequently cast as corporate leads, doctors and senior officers.',
    bgTone: '#121822',
    monogram: 'FM',
  },
  {
    id: 'TEST-ARTIST-07',
    code: 'BKTA-2026-99007',
    fullName: 'Anumta Javed (Test)',
    fatherOrHusbandName: 'Javed Iqbal',
    city: 'Lahore',
    age: 19,
    gender: 'Female',
    categories: ['Artist / Actress', 'Model'],
    dialogueType: 'Talky',
    experienceTier: 'Fresh',
    growthTier: 'Rising',
    skills: ['Youth Commercial', 'Dance', 'Comedy Timing'],
    performanceTags: ['Comedy Timing', 'Commercial Model', 'Digital / Reels'],
    languages: ['Urdu', 'English', 'Punjabi'],
    rating: 4.7,
    shootsCompleted: 4,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'Easypaisa',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-24',
    headline: 'Gen-Z Brand Ambassador & Sitcom Performer',
    bio: 'High-energy youth commercial talent and digital creator for beverage and telecom TVCs.',
    bgTone: '#211420',
    monogram: 'AJ',
  },
  {
    id: 'TEST-ARTIST-08',
    code: 'BKTA-2026-99008',
    fullName: 'Daniyal Baig (Test)',
    fatherOrHusbandName: 'Mirza Arif Baig',
    city: 'Karachi',
    age: 26,
    gender: 'Male',
    categories: ['Artist / Actor', 'Theater Artist'],
    dialogueType: 'Talky',
    experienceTier: 'Senior',
    growthTier: 'Star',
    skills: ['Stage Drama', 'Urdu Diction', 'Dialogue Delivery'],
    performanceTags: ['Lead Potential', 'Comedy Timing', 'Emotional Drama'],
    languages: ['Urdu', 'English'],
    rating: 4.9,
    shootsCompleted: 21,
    verificationStatus: 'verified',
    registrationFeeStatus: 'paid',
    paymentMethod: 'Cash',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-25',
    headline: 'NAPA Theater Trained Lead Actor',
    bio: 'Stage-trained performer known for crisp Urdu diction and intense dramatic range.',
    bgTone: '#1a1b14',
    monogram: 'DB',
  },
  {
    id: 'TEST-ARTIST-09',
    code: 'BKTA-2026-99009',
    fullName: 'Hira Nawaz (Test Pending)',
    fatherOrHusbandName: 'Nawaz Khan',
    city: 'Karachi',
    age: 23,
    gender: 'Female',
    categories: ['Artist / Actress', 'Model'],
    dialogueType: 'Talky',
    experienceTier: 'Fresh',
    growthTier: 'Rising',
    skills: ['TVC Expression', 'Urdu Dialogue'],
    performanceTags: ['Commercial Model'],
    languages: ['Urdu', 'English'],
    rating: 0,
    shootsCompleted: 0,
    verificationStatus: 'pending_office_verification',
    registrationFeeStatus: 'paid',
    paymentMethod: 'Easypaisa',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-28',
    headline: 'Fresh Audition Candidate — Ready for Live Verification Trigger',
    bio: 'Awaiting live office verification & badge approval in Admin portal.',
    bgTone: '#1e1717',
    monogram: 'HN',
  },
  {
    id: 'TEST-ARTIST-10',
    code: 'BKTA-2026-99010',
    fullName: 'Usman Gillani (Test Pending)',
    fatherOrHusbandName: 'Tariq Gillani',
    city: 'Karachi',
    age: 25,
    gender: 'Male',
    categories: ['Artist / Actor', 'Ensemble / Continuity'],
    dialogueType: 'Both',
    experienceTier: 'Fresh',
    growthTier: 'Rising',
    skills: ['Action', 'Cricket', 'Continuity'],
    performanceTags: ['Extra / Atmosphere'],
    languages: ['Urdu', 'Punjabi'],
    rating: 0,
    shootsCompleted: 0,
    verificationStatus: 'pending_office_verification',
    registrationFeeStatus: 'pending_confirmation',
    paymentMethod: 'Cash',
    registrationFeeAmount: 1250,
    auditionDate: '2027-01-29',
    headline: 'Fresh Audition Candidate — Cash Slip & Verification Test',
    bio: 'Pending physical cash verification & live approval trigger test.',
    bgTone: '#161b18',
    monogram: 'UG',
  },
];

const TEST_PROJECT_IDS = ['TEST-PROJ-01', 'TEST-PROJ-02', 'TEST-PROJ-03'];
const TEST_ASSIGNMENT_IDS = [
  'TEST-ASSIGN-01',
  'TEST-ASSIGN-02',
  'TEST-ASSIGN-03',
  'TEST-ASSIGN-04',
  'TEST-ASSIGN-05',
  'TEST-ASSIGN-06',
];
const TEST_TX_REFS = [
  'TEST-TX-01',
  'TEST-TX-02',
  'TEST-TX-03',
  'TEST-TX-04',
  'TEST-TX-05',
  'TEST-TX-06',
  'TEST-TX-07',
  'TEST-TX-08',
  'TEST-TX-09',
  'TEST-TX-10',
];
const TEST_LEDGER_IDS = ['TEST-LEDGER-01', 'TEST-LEDGER-02'];
const TEST_BILLING_IDS = ['TEST-BILL-01', 'TEST-BILL-02', 'TEST-BILL-03'];
const TEST_HR_IDS = ['TEST-HR-01', 'TEST-HR-02', 'TEST-HR-03'];
const TEST_PROD_REG_IDS = ['TEST-PROD-REG-01', 'TEST-PROD-REG-02'];
const TEST_REQ_IDS = ['TEST-REQ-01', 'TEST-REQ-02'];
const TEST_CALL_IDS = ['TEST-CALL-01', 'TEST-CALL-02'];
const TEST_UPD_IDS = ['TEST-UPD-01', 'TEST-UPD-02'];
const TEST_AUD_IDS = ['TEST-AUD-01', 'TEST-AUD-02'];
const TEST_COMM_IDS = ['TEST-COMM-01', 'TEST-COMM-02'];
const TEST_NOTIF_IDS = ['TEST-NOTIF-01', 'TEST-NOTIF-02'];

export async function seedTestRunSuite(adminUid: string, adminEmail: string): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);

  // 1. Seed 10 Test Artists first (satisfies exists() checks for child/dependent records)
  for (let i = 0; i < TEST_ARTISTS.length; i++) {
    const a = TEST_ARTISTS[i];
    const photoUrl = buildPortraitSvgDataUrl(a.monogram, a.bgTone, a.code);
    await setDoc(doc(db, 'artists', a.id), {
      uid: a.id,
      artistCode: a.code,
      fullName: a.fullName,
      city: a.city,
      age: a.age,
      gender: a.gender,
      heightCm: a.gender === 'Female' ? 166 : 178,
      weightKg: a.gender === 'Female' ? 56 : 72,
      categories: a.categories,
      dialogueType: a.dialogueType,
      experienceTier: a.experienceTier,
      growthTier: a.growthTier,
      skills: a.skills,
      performanceTags: a.performanceTags,
      languages: a.languages,
      rating: a.rating,
      ratingCount: a.rating > 0 ? 3 : 0,
      ...(a.rating > 0
        ? {
            internalRating: {
              actingSkill: 5,
              cameraConfidence: 5,
              punctuality: 5,
              professionalism: 4,
              overall: a.rating,
              notes: 'Test run seeded internal evaluation.',
              ratedBy: adminEmail || 'Super Admin',
              ratedByRole: 'super_admin',
              updatedAtLabel: today,
            },
          }
        : {}),
      shootsCompleted: a.shootsCompleted,
      offersReceived: a.shootsCompleted + 1,
      offersAccepted: a.shootsCompleted,
      verificationStatus: a.verificationStatus,
      registrationFeeStatus: a.registrationFeeStatus,
      registrationFeeAmount: a.registrationFeeAmount,
      paymentMethod: a.paymentMethod,
      auditionDate: a.auditionDate,
      auditionNotes: `Test audition slot at Karachi studio (${a.auditionDate}).`,
      photoUrl,
      isMinor: false,
      available: true,
      totalEarned: a.shootsCompleted * 3500,
      totalPaid: a.shootsCompleted * 3000,
      referredCount: i === 0 ? 1 : 0,
      referralEarningsPkr: i === 0 ? 100 : 0,
      bio: a.bio,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'artists', a.id, 'private', 'pii'), {
      uid: a.id,
      fatherOrHusbandName: a.fatherOrHusbandName,
      cnic: `42101-889900${i}-1`,
      maskedCnic: 'XXXXX-XXXXXXX-1',
      residentialAddress: `Block ${i + 1}, Gulshan / DHA Test Address, ${a.city}`,
      email: `test.artist.${i + 1}@bkta.test`,
      mobile1: `0300990010${i}`,
      mobile1Whatsapp: true,
      cnicFrontUploaded: true,
      cnicBackUploaded: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'public_verifications', a.code), {
      uid: a.id,
      artistId: a.id,
      artistCode: a.code,
      fullName: a.fullName,
      city: a.city,
      categories: a.categories,
      performanceTags: a.performanceTags,
      photoUrl,
      experienceTier: a.experienceTier,
      growthTier: a.growthTier,
      rating: a.rating,
      shootsCompleted: a.shootsCompleted,
      verificationStatus: a.verificationStatus,
      certificateIssued: a.verificationStatus === 'verified',
      updatedAt: serverTimestamp(),
    });

    if (a.verificationStatus === 'verified') {
      await setDoc(doc(db, 'artist_showcases', a.id), {
        uid: a.id,
        artistId: a.id,
        artistCode: a.code,
        fullName: a.fullName,
        headline: a.headline,
        bio: a.bio,
        city: a.city,
        age: a.age,
        gender: a.gender,
        heightCm: a.gender === 'Female' ? 166 : 178,
        dialogueType: a.dialogueType,
        growthTier: a.growthTier,
        categories: a.categories,
        skills: a.skills,
        performanceTags: a.performanceTags,
        languages: a.languages,
        rating: a.rating,
        shootsCompleted: a.shootsCompleted,
        available: true,
        coverPhotoUrl: photoUrl,
        items: [
          {
            id: `work_${i + 1}`,
            title: `${a.fullName.replace(' (Test)', '')} — Featured Drama Reel`,
            mediaType: 'Drama Clip',
            role: a.performanceTags[0] || 'Featured Performer',
            production: 'BKTA Test Run Production',
            year: '2026',
            imageUrl: photoUrl,
            caption: 'Sample verified showcase portfolio card for producer evaluation.',
          },
        ],
        published: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  // 2. Seed 3 Projects & 6 Assignments
  const sampleProjects = [
    {
      id: 'TEST-PROJ-01',
      projectCode: 'BKTA-P-901',
      title: 'Ramzan Special Serial Ep 1 (Test)',
      productionHouse: 'Six Sigma Plus (Test)',
      city: 'Karachi',
      shootDate: today,
      requiredCount: 15,
      seniorRatioPct: 30,
      freshRatioPct: 70,
      productionRatePkr: 4000,
      artistRatePkr: 2500,
      status: 'active',
      invoiceStatus: 'billed',
      totalBilledPkr: 60000,
      totalReceivedPkr: 30000,
    },
    {
      id: 'TEST-PROJ-02',
      projectCode: 'BKTA-P-902',
      title: 'Eid Telecom TVC Shoot (Test)',
      productionHouse: 'Big Bang Media (Test)',
      city: 'Lahore',
      shootDate: '2027-01-22',
      requiredCount: 10,
      seniorRatioPct: 40,
      freshRatioPct: 60,
      productionRatePkr: 5000,
      artistRatePkr: 3200,
      status: 'pending_closure',
      invoiceStatus: 'unbilled',
      totalBilledPkr: 0,
      totalReceivedPkr: 0,
    },
    {
      id: 'TEST-PROJ-03',
      projectCode: 'BKTA-P-903',
      title: 'Karachi Crime Thriller Pilot (Test)',
      productionHouse: '7th Sky Entertainment (Test)',
      city: 'Karachi',
      shootDate: '2027-01-25',
      requiredCount: 12,
      seniorRatioPct: 30,
      freshRatioPct: 70,
      productionRatePkr: 4500,
      artistRatePkr: 2800,
      status: 'open',
      invoiceStatus: 'unbilled',
      totalBilledPkr: 0,
      totalReceivedPkr: 0,
    },
  ];

  for (const p of sampleProjects) {
    await setDoc(doc(db, 'projects', p.id), {
      ...p,
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (let i = 0; i < 6; i++) {
    const a = TEST_ARTISTS[i];
    const proj = sampleProjects[i % 2];
    await setDoc(doc(db, 'assignments', TEST_ASSIGNMENT_IDS[i]), {
      projectId: proj.id,
      projectTitle: proj.title,
      productionHouse: proj.productionHouse,
      shootDate: proj.shootDate,
      artistId: a.id,
      artistUid: a.id,
      artistCode: a.code,
      artistName: a.fullName,
      experienceTier: a.experienceTier,
      roleLabel: a.performanceTags[0] || 'Featured',
      offerStatus: 'accepted',
      attendanceStatus: i % 2 === 0 ? 'reached' : 'pending',
      artistRatePkr: proj.artistRatePkr,
      productionRatePkr: proj.productionRatePkr,
      payoutStatus: 'pending_closure',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 3. Seed 10 Transactions (Easypaisa, JazzCash, Petty Cash, Bank + Outflow)
  const txAccounts = [
    'Easypaisa Merchant',
    'JazzCash Merchant',
    'Petty Cash',
    'Easypaisa Merchant',
    'Petty Cash',
    'JazzCash Merchant',
    'Petty Cash',
    'Meezan Bank',
    'Petty Cash',
    'Easypaisa Merchant',
  ] as const;

  for (let i = 0; i < 10; i++) {
    const a = TEST_ARTISTS[i];
    const isOutflow = i === 8;
    await setDoc(doc(db, 'transactions', TEST_TX_REFS[i]), {
      txRef: TEST_TX_REFS[i],
      direction: isOutflow ? 'outflow' : 'inflow',
      category: isOutflow
        ? 'onset_conveyance_food'
        : i === 7
          ? 'production_receivable'
          : 'registration_fee',
      account: txAccounts[i],
      amountPkr: isOutflow ? 1800 : i === 7 ? 30000 : 1250,
      status: i === 9 ? 'pending' : 'completed',
      artistId: a.id,
      artistUid: a.id,
      partyName: isOutflow ? 'On-Set Tea & Conveyance (Test)' : a.fullName,
      notes: `Seeded Test Run entry #${i + 1}`,
      txDate: today,
      recordedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 4. Seed 2 Production Ledgers & 3 Production Billings
  await setDoc(doc(db, 'production_ledgers', TEST_LEDGER_IDS[0]), {
    entityType: 'production_house',
    name: 'Six Sigma Plus (Test)',
    contactPerson: 'Farhan Siddiqui',
    contactPhone: '03219900111',
    contactEmail: 'casting.test@sixsigma.pk',
    city: 'Karachi',
    defaultPerHeadCoordPkr: 350,
    totalBilledPkr: 60000,
    totalClearedPkr: 30000,
    totalCoordExpensePkr: 5250,
    totalCoordPaidPkr: 0,
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'production_ledgers', TEST_LEDGER_IDS[1]), {
    entityType: 'coordinator',
    name: 'Karachi Line Coordinators (Test)',
    contactPerson: 'Kashif Raza',
    contactPhone: '03339900222',
    contactEmail: 'kashif.test@bkta.test',
    city: 'Karachi',
    defaultPerHeadCoordPkr: 300,
    totalBilledPkr: 42000,
    totalClearedPkr: 42000,
    totalCoordExpensePkr: 3600,
    totalCoordPaidPkr: 3600,
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const billItems = [
    {
      id: TEST_BILLING_IDS[0],
      ledgerId: TEST_LEDGER_IDS[0],
      productionHouseName: 'Six Sigma Plus (Test)',
      projectTitle: 'Ramzan Special Serial Ep 1 (Test)',
      headCount: 15,
      perHeadCoordRatePkr: 350,
      totalCoordExpensePkr: 5250,
      totalBillAmountPkr: 60000,
      clearedAmountPkr: 30000,
      billPaymentStatus: 'partially_paid',
      coordinationPayoutStatus: 'locked_until_bill_cleared',
      dueDate: '2027-01-30',
    },
    {
      id: TEST_BILLING_IDS[1],
      ledgerId: TEST_LEDGER_IDS[1],
      productionHouseName: 'Karachi Line Coordinators (Test)',
      projectTitle: 'Cleared Drama Episode 4 (Test)',
      headCount: 12,
      perHeadCoordRatePkr: 300,
      totalCoordExpensePkr: 3600,
      totalBillAmountPkr: 42000,
      clearedAmountPkr: 42000,
      billPaymentStatus: 'cleared',
      coordinationPayoutStatus: 'paid',
      dueDate: today,
    },
    {
      id: TEST_BILLING_IDS[2],
      ledgerId: TEST_LEDGER_IDS[0],
      productionHouseName: 'Six Sigma Plus (Test)',
      projectTitle: 'Pending Brand Shoot Invoice (Test)',
      headCount: 8,
      perHeadCoordRatePkr: 350,
      totalCoordExpensePkr: 2800,
      totalBillAmountPkr: 32000,
      clearedAmountPkr: 0,
      billPaymentStatus: 'pending',
      coordinationPayoutStatus: 'locked_until_bill_cleared',
      dueDate: '2027-02-05',
    },
  ];
  for (const b of billItems) {
    await setDoc(doc(db, 'production_billings', b.id), {
      billRef: b.id,
      ...b,
      reminderCount: 0,
      notes: 'Seeded test billing entry',
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 5. Seed 3 HR Records (Joining Forms & Agreements)
  const hrSeed: {
    id: string;
    code: string;
    name: string;
    father: string;
    designation: StaffRoleType;
    salary: number;
    status: 'signed' | 'pending_signature';
  }[] = [
    {
      id: TEST_HR_IDS[0],
      code: 'BKTA-EMP-901',
      name: 'Nadia Hussain (Test)',
      father: 'Hussain Ali',
      designation: 'agency_manager',
      salary: 65000,
      status: 'signed',
    },
    {
      id: TEST_HR_IDS[1],
      code: 'BKTA-EMP-902',
      name: 'Saad Akram (Test)',
      father: 'Akram Malik',
      designation: 'registration_officer',
      salary: 45000,
      status: 'signed',
    },
    {
      id: TEST_HR_IDS[2],
      code: 'BKTA-EMP-903',
      name: 'Zainab Mirza (Test)',
      father: 'Imran Mirza',
      designation: 'talent_manager',
      salary: 42000,
      status: 'pending_signature',
    },
  ];
  for (let i = 0; i < hrSeed.length; i++) {
    const h = hrSeed[i];
    await setDoc(doc(db, 'hr_records', h.id), {
      employeeCode: h.code,
      fullName: h.name,
      fatherOrGuardianName: h.father,
      cnic: `42201-556677${i}-3`,
      contactWhatsapp: `0345990030${i}`,
      email: `hr.test.${i + 1}@bkta.test`,
      designation: h.designation,
      joiningDate: today,
      monthlySalaryPkr: h.salary,
      emergencyContact: '0300-1122334 (Family)',
      dutiesSummary: `Seeded BKTA duties for ${h.designation.replace(/_/g, ' ')}.`,
      agreementStatus: h.status,
      ...(h.status === 'signed' ? { signedAtLabel: today } : {}),
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 6. Seed 2 Production House Registrations + 2 Owner Talent Hire Requests
  await setDoc(doc(db, 'production_registrations', TEST_PROD_REG_IDS[0]), {
    uid: TEST_PROD_REG_IDS[0],
    entityType: 'production_house',
    companyName: 'Everready Films Karachi (Test Pending)',
    contactPerson: 'Kamran Sheikh',
    contactPhone: '03229900401',
    contactEmail: 'casting@everready.test',
    city: 'Karachi',
    ntnOrPortfolio: 'NTN-998877-TEST · Drama & Feature Production',
    bio: 'Awaiting Owner review to unlock Private Casting Directory.',
    status: 'pending_approval',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'production_registrations', TEST_PROD_REG_IDS[1]), {
    uid: TEST_PROD_REG_IDS[1],
    entityType: 'coordinator',
    companyName: 'Clifton Commercial Line Team (Test)',
    contactPerson: 'Raza Haider',
    contactPhone: '03349900402',
    contactEmail: 'line@clifton.test',
    city: 'Karachi',
    ntnOrPortfolio: 'TVC Line Producer',
    bio: 'Commercial line coordinator approved in test run.',
    status: 'approved',
    reviewedBy: adminEmail || adminUid,
    reviewedAtLabel: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await setDoc(doc(db, 'talent_requests', TEST_REQ_IDS[0]), {
    requestRef: 'BKTA-REQ-9901',
    productionHouseUid: TEST_PROD_REG_IDS[1],
    productionHouseName: 'Six Sigma Plus (Test)',
    coordinatorName: 'Farhan Siddiqui',
    projectTitle: 'Eid Mega Drama Episode 8 (Test)',
    shootDates: 'Jan 24–26, 2027',
    city: 'Karachi',
    roleNotes: 'Lead sister dialogue character, 3 days call-sheet.',
    offeredBudgetPkr: 6000,
    requestedArtistId: TEST_ARTISTS[0].id,
    requestedArtistCode: TEST_ARTISTS[0].code,
    requestedArtistName: TEST_ARTISTS[0].fullName,
    requestedArtistCity: TEST_ARTISTS[0].city,
    status: 'pending_owner_review',
    ownerNotes: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'talent_requests', TEST_REQ_IDS[1]), {
    requestRef: 'BKTA-REQ-9902',
    productionHouseUid: TEST_PROD_REG_IDS[1],
    productionHouseName: 'Clifton Commercial Line Team (Test)',
    coordinatorName: 'Raza Haider',
    projectTitle: 'Tea Brand National TVC (Test)',
    shootDates: 'Jan 29, 2027',
    city: 'Lahore',
    roleNotes: 'Commercial voiceover & host segment.',
    offeredBudgetPkr: 8500,
    requestedArtistId: TEST_ARTISTS[3].id,
    requestedArtistCode: TEST_ARTISTS[3].code,
    requestedArtistName: TEST_ARTISTS[3].fullName,
    requestedArtistCity: TEST_ARTISTS[3].city,
    status: 'approved_lined_up',
    ownerNotes: 'Confirmed availability via BKTA Owner desk; call time shared with Talent Manager.',
    approvedBy: adminEmail || adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 7. Seed Casting Calls, Updates, Auditions, Communications & Notifications
  await setDoc(doc(db, 'casting_calls', TEST_CALL_IDS[0]), {
    title: 'New Year Drama Lead & Supporting Auditions (Test)',
    productionHouse: 'BKTA Partner Network',
    projectType: 'Television Drama',
    city: 'Karachi',
    roleType: 'Talky',
    requiredCount: 15,
    shootDate: '2027-02-02',
    description: 'Sample seeded casting call for verified actors & actresses.',
    visibility: 'public',
    status: 'open',
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'casting_calls', TEST_CALL_IDS[1]), {
    title: 'Ramzan Beverage TVC Models (Test)',
    productionHouse: 'BKTA Brand Partners',
    projectType: 'Commercial / TVC',
    city: 'Lahore',
    roleType: 'Both',
    requiredCount: 8,
    shootDate: '2027-02-06',
    description: 'Sample seeded commercial casting call.',
    visibility: 'public',
    status: 'open',
    createdBy: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await setDoc(doc(db, 'updates', TEST_UPD_IDS[0]), {
    title: 'Studio Auditions Open for Q1 Drama Slate (Test)',
    category: 'Audition',
    summary: 'Karachi & Lahore verified roster slots scheduled through January 31, 2027.',
    dateLabel: today,
    published: true,
    authorUid: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'updates', TEST_UPD_IDS[1]), {
    title: 'BKTA Verified Digital ID Cards Live Across Mobile App (Test)',
    category: 'News',
    summary: 'Verified talent can download QR digital ID cards and receive instant verification alerts.',
    dateLabel: today,
    published: true,
    authorUid: adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await setDoc(doc(db, 'auditions', TEST_AUD_IDS[0]), {
    artistId: TEST_ARTISTS[0].id,
    artistUid: TEST_ARTISTS[0].id,
    artistCode: TEST_ARTISTS[0].code,
    artistName: TEST_ARTISTS[0].fullName,
    auditionDate: '2027-01-18',
    auditionTime: '14:00',
    studioLocation: 'BKTA Karachi Studio',
    officerUid: adminUid,
    officerName: adminEmail || 'Admin',
    status: 'delivered',
    notes: 'Test run studio audition clip delivered.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'auditions', TEST_AUD_IDS[1]), {
    artistId: TEST_ARTISTS[8].id,
    artistUid: TEST_ARTISTS[8].id,
    artistCode: TEST_ARTISTS[8].code,
    artistName: TEST_ARTISTS[8].fullName,
    auditionDate: '2027-01-28',
    auditionTime: '15:30',
    studioLocation: 'BKTA Karachi Studio',
    officerUid: adminUid,
    officerName: adminEmail || 'Admin',
    status: 'scheduled',
    notes: 'Pending studio recording & verification test.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await setDoc(doc(db, 'artist_communications', TEST_COMM_IDS[0]), {
    commRef: 'TEST-COMM-01',
    artistId: TEST_ARTISTS[0].id,
    artistUid: TEST_ARTISTS[0].id,
    artistCode: TEST_ARTISTS[0].code,
    artistName: TEST_ARTISTS[0].fullName,
    channel: 'WhatsApp',
    category: 'audition_invite',
    auditionDate: '2027-01-18',
    auditionTime: '14:00',
    recipientMobile: '03009900100',
    messageBody: 'BKTA Audition Invite: Report at Karachi Studio at 2:00 PM.',
    deliveryStatus: 'sent',
    sentAtLabel: today,
    sentBy: adminUid,
    createdAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'artist_communications', TEST_COMM_IDS[1]), {
    commRef: 'TEST-COMM-02',
    artistId: TEST_ARTISTS[8].id,
    artistUid: TEST_ARTISTS[8].id,
    artistCode: TEST_ARTISTS[8].code,
    artistName: TEST_ARTISTS[8].fullName,
    channel: 'SMS',
    category: 'audition_reminder',
    auditionDate: '2027-01-28',
    auditionTime: '15:30',
    recipientMobile: '03009900108',
    messageBody: 'BKTA Audition Reminder for Jan 28 at Karachi Studio.',
    deliveryStatus: 'sent',
    sentAtLabel: today,
    sentBy: adminUid,
    createdAt: serverTimestamp(),
  });

  await setDoc(doc(db, 'notifications', TEST_NOTIF_IDS[0]), {
    recipientUid: TEST_ARTISTS[0].id,
    title: 'BKTA Profile Verified & Digital ID Unlocked',
    body: 'Congratulations! Your profile is BKTA Verified. Printable ID Card & Showcase are now active.',
    type: 'verification',
    read: false,
    linkHash: '#portal/artist',
    createdBy: adminUid,
    createdAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'notifications', TEST_NOTIF_IDS[1]), {
    recipientUid: TEST_ARTISTS[1].id,
    title: 'Upcoming Audition & Call-Sheet Ready',
    body: 'Your BKTA verification and call-sheet status synced live.',
    type: 'audition',
    read: false,
    linkHash: '#portal/artist',
    createdBy: adminUid,
    createdAt: serverTimestamp(),
  });

  return 'Seeded 10 test talent (8 Verified + 2 Pending), 10 accounts entries, 3 projects, 6 assignments, 2 production ledgers, 3 bills, 3 HR records, 2 production registrations and 2 Owner talent requests.';
}

export async function purgeTestRunSuite(): Promise<string> {
  const deletions: Promise<void>[] = [];

  for (const id of TEST_ASSIGNMENT_IDS) {
    deletions.push(deleteDoc(doc(db, 'assignments', id)).catch(() => {}));
  }
  for (const id of TEST_TX_REFS) {
    deletions.push(deleteDoc(doc(db, 'transactions', id)).catch(() => {}));
  }
  for (const id of TEST_BILLING_IDS) {
    deletions.push(deleteDoc(doc(db, 'production_billings', id)).catch(() => {}));
  }
  for (const id of TEST_LEDGER_IDS) {
    deletions.push(deleteDoc(doc(db, 'production_ledgers', id)).catch(() => {}));
  }
  for (const id of TEST_HR_IDS) {
    deletions.push(deleteDoc(doc(db, 'hr_records', id)).catch(() => {}));
  }
  for (const id of TEST_REQ_IDS) {
    deletions.push(deleteDoc(doc(db, 'talent_requests', id)).catch(() => {}));
  }
  for (const id of TEST_PROD_REG_IDS) {
    deletions.push(deleteDoc(doc(db, 'production_registrations', id)).catch(() => {}));
  }
  for (const id of TEST_CALL_IDS) {
    deletions.push(deleteDoc(doc(db, 'casting_calls', id)).catch(() => {}));
  }
  for (const id of TEST_UPD_IDS) {
    deletions.push(deleteDoc(doc(db, 'updates', id)).catch(() => {}));
  }
  for (const id of TEST_AUD_IDS) {
    deletions.push(deleteDoc(doc(db, 'auditions', id)).catch(() => {}));
  }
  for (const id of TEST_COMM_IDS) {
    deletions.push(deleteDoc(doc(db, 'artist_communications', id)).catch(() => {}));
  }
  for (const id of TEST_NOTIF_IDS) {
    deletions.push(deleteDoc(doc(db, 'notifications', id)).catch(() => {}));
  }
  for (const id of TEST_PROJECT_IDS) {
    deletions.push(deleteDoc(doc(db, 'projects', id)).catch(() => {}));
  }

  for (const a of TEST_ARTISTS) {
    deletions.push(deleteDoc(doc(db, 'artist_showcases', a.id)).catch(() => {}));
    deletions.push(deleteDoc(doc(db, 'public_verifications', a.code)).catch(() => {}));
    deletions.push(deleteDoc(doc(db, 'artists', a.id, 'private', 'pii')).catch(() => {}));
  }

  await Promise.all(deletions);

  // Delete parent artist docs after dependent child/PII docs
  await Promise.all(
    TEST_ARTISTS.map((a) => deleteDoc(doc(collection(db, 'artists'), a.id)).catch(() => {}))
  );

  return 'Removed all seeded TEST-* dummy records cleanly across all collections.';
}
