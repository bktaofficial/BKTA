import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  BKTA_AGENCY_INFO,
  parseCompanyBranches,
  type CompanySettingsPublic,
} from '../types/bkta';

export interface CorporateProfileMetrics {
  registeredArtistsCount: number;
  verifiedArtistsCount: number;
  totalProjectsCount: number;
  closedProjectsCount: number;
  productionHousesCount: number;
  auditionsCount: number;
  assignmentsCount: number;
  cumulativePlacementsToDate: number;
  year2025Placements: number;
  year2026Placements: number;
}

function getEnabledSocials(settings: CompanySettingsPublic): { label: string; url: string }[] {
  const list: { label: string; url: string }[] = [];
  if (settings.socialInstagramEnabled && settings.socialInstagram?.trim()) {
    list.push({ label: 'Instagram', url: settings.socialInstagram.trim() });
  }
  if (settings.socialFacebookEnabled && settings.socialFacebook?.trim()) {
    list.push({ label: 'Facebook', url: settings.socialFacebook.trim() });
  }
  if (settings.socialYoutubeEnabled && settings.socialYoutube?.trim()) {
    list.push({ label: 'YouTube', url: settings.socialYoutube.trim() });
  }
  if (settings.socialTiktokEnabled && settings.socialTiktok?.trim()) {
    list.push({ label: 'TikTok', url: settings.socialTiktok.trim() });
  }
  if (settings.socialLinkedinEnabled && settings.socialLinkedin?.trim()) {
    list.push({ label: 'LinkedIn', url: settings.socialLinkedin.trim() });
  }
  return list;
}

async function loadLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('logo load failed'));
      img.src = '/bkta-logo.png';
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 240;
    canvas.height = img.naturalHeight || 80;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export async function generateCorporateProfilePdf(
  settings: CompanySettingsPublic,
  metrics: CorporateProfileMetrics,
  versionLabel: string
): Promise<{ generatedAtLabel: string }> {
  const generatedAtLabel = new Date().toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const logoDataUrl = await loadLogoDataUrl();
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const branches = parseCompanyBranches(settings.branchesJson);
  const socials = getEnabledSocials(settings);

  // Luxury obsidian cover header with brand gold hairline + logo
  doc.setFillColor(11, 11, 16);
  doc.rect(0, 0, pageWidth, 128, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 125, pageWidth, 3, 'F');

  let titleStartX = 40;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', 40, 26, 56, 56);
      titleStartX = 110;
    } catch {
      titleStartX = 40;
    }
  }

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('OFFICIAL CORPORATE BUSINESS PROFILE', titleStartX, 34);

  doc.setTextColor(243, 229, 171);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.text(settings.agencyName, titleStartX, 58);

  doc.setTextColor(235, 232, 220);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    settings.tagline || 'Verified Talent Discovery, Studio Screenings & Production Casting Operations',
    titleStartX,
    77
  );

  doc.setTextColor(180, 180, 192);
  doc.setFontSize(8.5);
  doc.text(
    `Profile ${versionLabel}  |  Settings Updated: ${settings.updatedAtLabel || 'Current'}  |  Generated: ${generatedAtLabel}`,
    40,
    108
  );

  let cursorY = 152;
  const ensureSpace = (needed: number) => {
    if (cursorY + needed > 760) {
      doc.addPage();
      cursorY = 48;
    }
  };

  // 1. Executive Overview & Vision / Mission
  doc.setTextColor(20, 20, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('1. Executive Overview, Vision & Mission', 40, cursorY);
  cursorY += 15;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const execText = doc.splitTextToSize(
    `Founded in ${settings.foundedYear || BKTA_AGENCY_INFO.foundedYear} under the leadership of ${settings.proprietorName}, ${settings.agencyName} (${settings.shortName || 'BKTA'}) is a Karachi-headquartered talent agency and structured production casting desk serving Pakistani television dramas, feature films, commercial campaigns and digital productions.\n\nVision & Mission: Eliminate informal casting middlemen by maintaining a CNIC-verified, QR-credentialed artist roster, delivering disciplined studio auditions, enforcing transparent 30/70 Senior-to-Fresh ratio casting and settling artist payouts on time through documented financial ledgers.`,
    pageWidth - 80
  );
  doc.text(execText, 40, cursorY);
  cursorY += execText.length * 12.5 + 18;

  // 2. Agency Identity, Legal Standing & Contacts
  ensureSpace(160);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('2. Agency Identity, Tax Registration & Official Contacts', 40, cursorY);
  cursorY += 8;

  autoTable(doc, {
    startY: cursorY,
    head: [['Field', 'Verified Corporate Record']],
    body: [
      ['Agency Name', settings.agencyName],
      ['Proprietor / Executive Owner', settings.proprietorName],
      ['Founded Year', String(settings.foundedYear || BKTA_AGENCY_INFO.foundedYear)],
      ['NTN Number', settings.ntn],
      ...(settings.sstNumber ? [['SST Registration', settings.sstNumber]] : []),
      ...(settings.secpOrRegistrationNo ? [['Registration / Chamber Ref', settings.secpOrRegistrationNo]] : []),
      ['Head Office Address', settings.headOfficeAddress],
      ['Official Phone & WhatsApp', settings.phoneDisplay],
      ['Official Domain', settings.websiteDomain || BKTA_AGENCY_INFO.domain],
      ...(settings.supportEmail ? [['Support Email', settings.supportEmail]] : []),
      ...(settings.castingEmail ? [['Casting Desk Email', settings.castingEmail]] : []),
      ...(settings.accountsEmail ? [['Accounts Email', settings.accountsEmail]] : []),
      ...(settings.careersEmail ? [['Careers Email', settings.careersEmail]] : []),
      ['Karachi Studio Hours', settings.karachiStudioHours || 'Mon–Sat · 10:00 AM – 7:00 PM PKT'],
    ],
    styles: { fontSize: 9, cellPadding: 4.5 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cursorY = (doc as any).lastAutoTable.finalY + 20;

  // 3. Core Services & Registration / Casting Process
  ensureSpace(140);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('3. Core Services & Casting Workflow', 40, cursorY);
  cursorY += 8;

  autoTable(doc, {
    startY: cursorY,
    head: [['Stage / Capability', 'Operational Standard']],
    body: [
      [
        'Identity & CNIC Screening',
        'Every applicant undergoes physical CNIC / B-Form verification at our Karachi office and receives an encrypted QR-verifiable Artist ID.',
      ],
      [
        'Studio Screenings & Auditions',
        'Scheduled screen tests, monologue evaluations and Talky/Mute dialogue grading recorded directly onto artist profiles.',
      ],
      [
        'Structured 30/70 Casting Ratio',
        'Balanced call-sheet matching combining experienced Senior performers (30%) and verified Fresh talent (70%) without double-booking conflicts.',
      ],
      [
        'On-Set Supervision & Ledgers',
        'Dedicated Talent Managers oversee reporting, shoot attendance and transparent per-head billing and payout reconciliation.',
      ],
    ],
    styles: { fontSize: 9, cellPadding: 4.5 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cursorY = (doc as any).lastAutoTable.finalY + 20;

  // 4. Verified Roster & Placement Track Record (Aggregate / Zero PII)
  ensureSpace(150);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('4. Verified Talent Roster & Placement Metrics (Live Sync)', 40, cursorY);
  cursorY += 8;

  autoTable(doc, {
    startY: cursorY,
    head: [['Operational Metric', 'Verified Figure']],
    body: [
      ['Cumulative Talent Placements (2022 to Date)', metrics.cumulativePlacementsToDate.toLocaleString('en-PK')],
      ['Last Year Placements', metrics.year2025Placements.toLocaleString('en-PK')],
      ['Current Year Placements', metrics.year2026Placements.toLocaleString('en-PK')],
      ['Active Registered Talent Profiles (Live DB)', String(metrics.registeredArtistsCount)],
      ['Officially CNIC & QR Verified Artists', String(metrics.verifiedArtistsCount)],
      ['Tracked Production Projects', `${metrics.totalProjectsCount} (${metrics.closedProjectsCount} completed)`],
      ['Studio Auditions Logged', String(metrics.auditionsCount)],
      ['Call-Sheet Assignments Logged', String(metrics.assignmentsCount)],
      ['Onboarded Production Partners', String(metrics.productionHousesCount)],
    ],
    styles: { fontSize: 9, cellPadding: 4.5 },
    headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
    alternateRowStyles: { fillColor: [248, 246, 240] },
    margin: { left: 40, right: 40 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cursorY = (doc as any).lastAutoTable.finalY + 20;

  // 5. Production House Collaboration & Networks Served
  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('5. Production House Collaboration & Networks Served', 40, cursorY);
  cursorY += 14;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const partnerLines = doc.splitTextToSize(
    `Approved production houses gain private access to BKTA's Casting Directory, filtered talent reels and transparent per-head coordination billing.\nPartner Houses & Networks Served: ${BKTA_AGENCY_INFO.clientsServed.join(', ')}.`,
    pageWidth - 80
  );
  doc.text(partnerLines, 40, cursorY);
  cursorY += partnerLines.length * 12.5 + 16;

  // 6. Branch Offices & Enabled Socials
  if (branches.length > 0) {
    ensureSpace(100);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('6. Branch & Regional Coordination Desks', 40, cursorY);
    cursorY += 8;
    autoTable(doc, {
      startY: cursorY,
      head: [['City', 'Desk Label', 'Address', 'Phone']],
      body: branches.map((b) => [b.city, b.label, b.address, b.phone || settings.phoneDisplay]),
      styles: { fontSize: 8.5, cellPadding: 4 },
      headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
      margin: { left: 40, right: 40 },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cursorY = (doc as any).lastAutoTable.finalY + 18;
  }

  if (socials.length > 0) {
    ensureSpace(90);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(
      `${branches.length > 0 ? '7' : '6'}. Official Digital & Social Channels`,
      40,
      cursorY
    );
    cursorY += 8;
    autoTable(doc, {
      startY: cursorY,
      head: [['Platform', 'Verified Official URL']],
      body: socials.map((s) => [s.label, s.url]),
      styles: { fontSize: 9, cellPadding: 4.5 },
      headStyles: { fillColor: [20, 20, 28], textColor: [243, 229, 171] },
      margin: { left: 40, right: 40 },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cursorY = (doc as any).lastAutoTable.finalY + 18;
  }

  // Closing compliance note
  ensureSpace(60);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(70, 70, 80);
  const closingLines = doc.splitTextToSize(
    `Issued electronically from ${settings.agencyName} centralized governance registry. Sensitive banking accounts and artist personal identity documents (CNIC/addresses) are omitted from corporate overview distributions in accordance with data protection policy.`,
    pageWidth - 80
  );
  doc.text(closingLines, 40, cursorY);

  // Page numbers & official copyright footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 120);
    doc.text(
      `${settings.footerCopyright}  |  NTN: ${settings.ntn}  |  Page ${i} of ${totalPages}`,
      40,
      doc.internal.pageSize.getHeight() - 24
    );
  }

  const slugDate = new Date().toISOString().slice(0, 10);
  doc.save(`BKTA-Corporate-Business-Profile-${slugDate}.pdf`);
  return { generatedAtLabel };
}

function makeDocxRow(cells: string[], isHeader = false): TableRow {
  return new TableRow({
    children: cells.map(
      (txt) =>
        new TableCell({
          width: { size: Math.floor(100 / Math.max(1, cells.length)), type: WidthType.PERCENTAGE },
          shading: isHeader ? { fill: '111116' } : undefined,
          borders: {
            top: { style: BorderStyle.SINGLE, size: 1, color: 'D4AF37' },
            bottom: { style: BorderStyle.SINGLE, size: 1, color: 'D4AF37' },
            left: { style: BorderStyle.SINGLE, size: 1, color: 'E5E5E5' },
            right: { style: BorderStyle.SINGLE, size: 1, color: 'E5E5E5' },
          },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: txt,
                  bold: isHeader,
                  color: isHeader ? 'F3E5AB' : '111116',
                  size: 20,
                }),
              ],
            }),
          ],
        })
    ),
  });
}

export async function generateCorporateProfileDocx(
  settings: CompanySettingsPublic,
  metrics: CorporateProfileMetrics,
  versionLabel: string
): Promise<{ generatedAtLabel: string }> {
  const generatedAtLabel = new Date().toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const socials = getEnabledSocials(settings);
  const branches = parseCompanyBranches(settings.branchesJson);

  const identityRows = [
    makeDocxRow(['Field', 'Verified Corporate Record'], true),
    makeDocxRow(['Agency Name', settings.agencyName]),
    makeDocxRow(['Proprietor / Owner', settings.proprietorName]),
    makeDocxRow(['Founded Year', String(settings.foundedYear || BKTA_AGENCY_INFO.foundedYear)]),
    makeDocxRow(['NTN Number', settings.ntn]),
    ...(settings.sstNumber ? [makeDocxRow(['SST Number', settings.sstNumber])] : []),
    ...(settings.secpOrRegistrationNo
      ? [makeDocxRow(['Registration / Chamber Ref', settings.secpOrRegistrationNo])]
      : []),
    makeDocxRow(['Head Office Address', settings.headOfficeAddress]),
    makeDocxRow(['Official Phone & WhatsApp', settings.phoneDisplay]),
    makeDocxRow(['Website', settings.websiteDomain || BKTA_AGENCY_INFO.domain]),
    ...(settings.supportEmail ? [makeDocxRow(['Support Email', settings.supportEmail])] : []),
    ...(settings.castingEmail ? [makeDocxRow(['Casting Email', settings.castingEmail])] : []),
    ...(settings.accountsEmail ? [makeDocxRow(['Accounts Email', settings.accountsEmail])] : []),
    ...(settings.careersEmail ? [makeDocxRow(['Careers Email', settings.careersEmail])] : []),
    makeDocxRow([
      'Karachi Studio Hours',
      settings.karachiStudioHours || 'Mon–Sat · 10:00 AM – 7:00 PM PKT',
    ]),
  ];

  const servicesRows = [
    makeDocxRow(['Stage / Capability', 'Operational Standard'], true),
    makeDocxRow([
      'Identity & CNIC Screening',
      'Physical original CNIC / B-Form verification at Karachi Head Office with QR-verifiable Artist ID.',
    ]),
    makeDocxRow([
      'Studio Screenings & Auditions',
      'In-studio screen tests, monologue evaluations and Talky/Mute dialogue grading synced to profiles.',
    ]),
    makeDocxRow([
      'Structured 30/70 Casting Ratio',
      'Balanced matching across experienced Senior talent (30%) and verified Fresh performers (70%) without schedule conflicts.',
    ]),
    makeDocxRow([
      'On-Set Coordination & Ledgers',
      'Talent Manager reporting supervision, shoot attendance tracking and transparent PKR financial reconciliation.',
    ]),
  ];

  const statsRows = [
    makeDocxRow(['Operational Metric', 'Verified Figure'], true),
    makeDocxRow([
      'Cumulative Talent Placements (2022 to Date)',
      metrics.cumulativePlacementsToDate.toLocaleString('en-PK'),
    ]),
    makeDocxRow(['Last Year Placements', metrics.year2025Placements.toLocaleString('en-PK')]),
    makeDocxRow(['Current Year Placements', metrics.year2026Placements.toLocaleString('en-PK')]),
    makeDocxRow(['Active Registered Talent (Live DB)', String(metrics.registeredArtistsCount)]),
    makeDocxRow(['Officially Verified Artists', String(metrics.verifiedArtistsCount)]),
    makeDocxRow([
      'Projects Managed',
      `${metrics.totalProjectsCount} (${metrics.closedProjectsCount} completed)`,
    ]),
    makeDocxRow(['Studio Auditions Logged', String(metrics.auditionsCount)]),
    makeDocxRow(['Call-Sheet Assignments Logged', String(metrics.assignmentsCount)]),
    makeDocxRow(['Onboarded Production Partners', String(metrics.productionHousesCount)]),
  ];

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: 'OFFICIAL CORPORATE BUSINESS PROFILE',
                bold: true,
                size: 18,
                color: 'B08B1F',
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.LEFT,
            children: [
              new TextRun({
                text: settings.agencyName,
                bold: true,
                size: 36,
                color: '111116',
              }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text:
                  settings.tagline ||
                  'Verified Talent Discovery, Studio Screenings & Casting Operations',
                italics: true,
                size: 22,
                color: '555555',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 240 },
            children: [
              new TextRun({
                text: `Corporate Profile ${versionLabel}  |  Settings Updated: ${
                  settings.updatedAtLabel || 'Current'
                }  |  Generated: ${generatedAtLabel}`,
                size: 18,
                color: '7A5C12',
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 120, after: 100 },
            children: [new TextRun({ text: '1. Executive Overview, Vision & Mission', bold: true })],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: `Founded in ${settings.foundedYear || BKTA_AGENCY_INFO.foundedYear} under the leadership of ${settings.proprietorName}, ${settings.agencyName} (${settings.shortName || 'BKTA'}) is a Karachi-headquartered talent agency and structured casting operations partner serving television dramas, feature films, commercial campaigns and digital productions across Pakistan.`,
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 180 },
            children: [
              new TextRun({ text: 'Vision & Mission: ', bold: true, size: 21 }),
              new TextRun({
                text: 'Eliminate informal middlemen through physical CNIC screening, QR-verifiable Artist credentials, structured 30/70 Senior-Fresh casting discipline and timely PKR financial ledgers.',
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 180, after: 100 },
            children: [
              new TextRun({
                text: '2. Agency Identity, Legal Standing & Official Contacts',
                bold: true,
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: identityRows,
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 100 },
            children: [new TextRun({ text: '3. Core Services & Casting Process', bold: true })],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: servicesRows,
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 100 },
            children: [
              new TextRun({ text: '4. Verified Talent Roster & Placement Metrics', bold: true }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: statsRows,
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 100 },
            children: [
              new TextRun({ text: '5. Production House Collaboration & Networks Served', bold: true }),
            ],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({ text: 'Production Houses & Networks Served: ', bold: true, size: 21 }),
              new TextRun({ text: BKTA_AGENCY_INFO.clientsServed.join(', '), size: 21 }),
            ],
          }),
          ...(branches.length > 0
            ? [
                new Paragraph({
                  heading: HeadingLevel.HEADING_2,
                  spacing: { before: 220, after: 100 },
                  children: [
                    new TextRun({ text: '6. Regional & Branch Coordination Desks', bold: true }),
                  ],
                }),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    makeDocxRow(['City', 'Desk Label', 'Address', 'Phone'], true),
                    ...branches.map((b) =>
                      makeDocxRow([b.city, b.label, b.address, b.phone || settings.phoneDisplay])
                    ),
                  ],
                }),
              ]
            : []),
          ...(socials.length > 0
            ? [
                new Paragraph({
                  heading: HeadingLevel.HEADING_2,
                  spacing: { before: 220, after: 100 },
                  children: [
                    new TextRun({
                      text: `${branches.length > 0 ? '7' : '6'}. Official Social Media Links`,
                      bold: true,
                    }),
                  ],
                }),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    makeDocxRow(['Platform', 'Official URL'], true),
                    ...socials.map((s) => makeDocxRow([s.label, s.url])),
                  ],
                }),
              ]
            : []),
          new Paragraph({
            spacing: { before: 240, after: 120 },
            children: [
              new TextRun({
                text: `Issued electronically from ${settings.agencyName} centralized governance registry. Sensitive banking IBAN/accounts and artist personal CNIC/residential records are excluded in compliance with BKTA privacy standards.`,
                italics: true,
                size: 18,
                color: '555555',
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 120 },
            children: [
              new TextRun({
                text: `${settings.footerCopyright}  |  NTN: ${settings.ntn}`,
                size: 18,
                color: '666666',
              }),
            ],
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slugDate = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `BKTA-Corporate-Business-Profile-${slugDate}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { generatedAtLabel };
}
