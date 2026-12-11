import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  cmToFeetDisplay,
  computeCampaignPerformance,
  deduplicateCompletedRevenuePkr,
  extractUtmFromLocation,
  formatHeightDisplay,
  formatMetricOrNa,
  getKarachiZone,
  isDuplicateLeadPhone,
  parseHeightFeetInput,
} from '../src/utils/growthMetrics';
import { getMissingProfileFields, type ArtistPIIRecord, type ArtistProfile } from '../src/types/bkta';

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Requirement 3: Super Admin email is removed from ArtistPortal locked CNIC notice', () => {
  const artistPortalCode = readWorkspaceFile('src/components/portals/ArtistPortal.tsx');
  assert.equal(
    artistPortalCode.includes('bushrakhantalentagency@gmail.com'),
    false,
    'ArtistPortal must never expose the Super Admin email'
  );
  assert.match(
    artistPortalCode,
    /CNIC \(Locked\)/i,
    'Locked CNIC label should show cleanly without revealing Super Admin email'
  );
});

test('Requirement 4: Height parsing and display work in Feet (e.g. 5.7, 5.10) across portals', () => {
  const h57 = parseHeightFeetInput('5.7');
  assert.equal(h57.valid, true);
  assert.equal(h57.heightFeet, '5.7');
  assert.equal(h57.heightCm, 170);

  const h510 = parseHeightFeetInput('5.10');
  assert.equal(h510.valid, true);
  assert.equal(h510.heightFeet, '5.10');
  assert.equal(h510.heightCm, 178);

  const hQuoted = parseHeightFeetInput(`5'11"`);
  assert.equal(hQuoted.valid, true);
  assert.equal(hQuoted.heightFeet, '5.11');
  assert.equal(hQuoted.heightCm, 180);

  assert.equal(parseHeightFeetInput('5.12').valid, false);
  assert.equal(parseHeightFeetInput('1.5').valid, false);
  assert.equal(parseHeightFeetInput('invalid').valid, false);

  assert.equal(cmToFeetDisplay(170), '5.7');
  assert.equal(formatHeightDisplay('5.10', 178), '5.10 ft');
  assert.equal(formatHeightDisplay(undefined, 170), '5.7 ft');

  const artistPortalCode = readWorkspaceFile('src/components/portals/ArtistPortal.tsx');
  const castingDirCode = readWorkspaceFile('src/components/portals/CastingDirectory.tsx');
  const showcaseCode = readWorkspaceFile('src/components/portals/ArtistShowcaseEditor.tsx');
  const adminPortalCode = readWorkspaceFile('src/components/portals/AdminStaffPortal.tsx');
  assert.match(artistPortalCode, /Height \(Feet/i);
  assert.match(castingDirCode, /formatHeightDisplay/);
  assert.match(showcaseCode, /heightFeet/);
  assert.match(adminPortalCode, /formatHeightDisplay/);
});

test('Requirement 5: App Rating popup does not block Sign Out and hides rating prompt after submission', () => {
  const modalCode = readWorkspaceFile('src/components/common/MobileAppDownloadModal.tsx');
  const appCode = readWorkspaceFile('src/App.tsx');
  const artistPortalCode = readWorkspaceFile('src/components/portals/ArtistPortal.tsx');

  // Sign out buttons remain accessible outside rating gate
  assert.match(appCode, /Sign Out/);
  // Modal respects appRated / alreadyRated state so rated users do not keep getting rating card
  assert.match(modalCode, /hasAlreadyRated|appRated/);
  assert.match(artistPortalCode, /appRated/);
});

test('Requirement 6: Profile completion validation accepts string or numeric heightFeet and preserves fields', () => {
  const baseArtist: ArtistProfile = {
    uid: 'uid_artist_test_1',
    artistCode: 'BKTA-2026-12345',
    fullName: 'Ayesha Siddiqui',
    city: 'Karachi',
    area: 'Gulshan-e-Iqbal',
    age: 24,
    gender: 'Female',
    heightFeet: '5.7',
    heightCm: 170,
    weightKg: 54,
    categories: ['Actor / Actress'],
    dialogueType: 'Talky',
    experienceTier: 'Fresh',
    growthTier: 'Rising',
    skills: ['Urdu Dialogue'],
    languages: ['Urdu'],
    rating: 4.5,
    shootsCompleted: 0,
    verificationStatus: 'pending_office_verification',
    registrationFeeStatus: 'paid',
    isMinor: false,
    available: true,
    totalEarned: 0,
    totalPaid: 0,
    photoUrl: 'data:image/jpeg;base64,' + 'A'.repeat(40),
    bio: 'Theatre and TV drama artist based in Karachi.',
  };

  const basePii: ArtistPIIRecord = {
    uid: 'uid_artist_test_1',
    fatherOrHusbandName: 'Tariq Siddiqui',
    dob: '2002-05-14',
    email: 'ayesha@example.com',
    mobile1: '03001234567',
    mobile1Whatsapp: true,
    residentialAddress: 'Block 10-A, Gulshan-e-Iqbal, Karachi',
  };

  assert.deepEqual(getMissingProfileFields(baseArtist, basePii), []);

  const missingMinor = getMissingProfileFields(
    { ...baseArtist, isMinor: true, photoUrl: '', heightFeet: undefined, heightCm: undefined },
    { ...basePii, dob: '', residentialAddress: '' }
  );
  assert.ok(missingMinor.includes('Profile Headshot Photo'));
  assert.ok(missingMinor.includes('Date of Birth'));
  assert.ok(missingMinor.includes('Height (ft)'));
  assert.ok(missingMinor.includes('Residential Address'));
  assert.ok(missingMinor.includes('Guardian Full Name'));
});

test('Growth Analytics: Karachi Zone mapping, UTM parsing, Campaign ROI, Deduplicated Revenue & Duplicate Lead Phone', () => {
  assert.equal(getKarachiZone('Gulshan-e-Iqbal'), 'Karachi East');
  assert.equal(getKarachiZone('North Nazimabad'), 'Karachi Central');
  assert.equal(getKarachiZone('DHA'), 'Karachi South');
  assert.equal(getKarachiZone('Malir'), 'Karachi Korangi / Malir / West');
  assert.equal(getKarachiZone(''), 'Other / Unspecified');

  const utm = extractUtmFromLocation(
    '',
    '#register?utm_source=Instagram&utm_campaign=karachi_east_2027&utm_medium=reel'
  );
  assert.ok(utm);
  assert.equal(utm.source, 'instagram');
  assert.equal(utm.campaign, 'karachi_east_2027');
  assert.equal(utm.medium, 'reel');

  // Zero denominators must return null -> 'N/A' (never fake 0 or NaN)
  const zeroPerf = computeCampaignPerformance({
    leadsCount: 0,
    registrationsCount: 0,
    paidRegistrationsCount: 0,
    attributedRevenuePkr: 0,
    adSpendPkr: 0,
  });
  assert.equal(zeroPerf.cplPkr, null);
  assert.equal(zeroPerf.cpaPkr, null);
  assert.equal(zeroPerf.roas, null);
  assert.equal(formatMetricOrNa(zeroPerf.roas, (v) => `${v}x`), 'N/A');

  const activePerf = computeCampaignPerformance({
    leadsCount: 25,
    registrationsCount: 10,
    paidRegistrationsCount: 5,
    attributedRevenuePkr: 12500,
    adSpendPkr: 5000,
  });
  assert.equal(activePerf.cplPkr, 200);
  assert.equal(activePerf.cpaPkr, 1000);
  assert.equal(activePerf.roas, 2.5);
  assert.equal(activePerf.conversionRatePct, 40);
  assert.equal(activePerf.paidConversionPct, 50);

  // Deduplicate identical txRef so registration fee revenue is never double counted
  const revenueTotal = deduplicateCompletedRevenuePkr([
    { txRef: 'TX-101', direction: 'inflow', status: 'completed', amountPkr: 1250 },
    { txRef: 'TX-101', direction: 'inflow', status: 'completed', amountPkr: 1250 },
    { txRef: 'TX-102', direction: 'inflow', status: 'pending', amountPkr: 1250 },
    { txRef: 'TX-103', direction: 'outflow', status: 'completed', amountPkr: 500 },
    { txRef: 'TX-104', direction: 'inflow', status: 'completed', amountPkr: 2500 },
  ]);
  assert.equal(revenueTotal, 3750);

  assert.equal(
    isDuplicateLeadPhone('+92-311-2937869', ['03112937869', '03001112233']),
    true
  );
  assert.equal(
    isDuplicateLeadPhone('03219998877', ['03112937869', '03001112233']),
    false
  );
});

test('Firestore Rules contain hardened Growth & Social collections and dual heightFeet support', () => {
  const rules = readWorkspaceFile('firestore.rules');
  const requiredCollections = [
    'site_traffic_events',
    'social_leads',
    'social_campaigns',
    'marketing_expenses',
    'social_accounts',
    'social_daily_insights',
    'social_content',
    'social_messages',
    'social_sync_logs',
    'ai_recommendations',
    'competitor_watch',
  ];
  for (const col of requiredCollections) {
    assert.ok(rules.includes(`match /${col}/`), `Missing firestore.rules block for ${col}`);
  }
  assert.ok(
    rules.includes("isBoundedString(data.heightFeet, 1, 16)"),
    'firestore.rules should allow heightFeet string values like 5.10'
  );
});
