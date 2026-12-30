import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

interface SamplePageSpec {
  heading: string;
  sectionLabel: string;
  paragraphs: string[];
}

interface SampleDocSpec {
  filename: string;
  title: string;
  subtitle: string;
  pages: SamplePageSpec[];
}

const SAMPLE_DOCS: SampleDocSpec[] = [
  {
    filename: 'Acme_Cloud_Security_and_Privacy_Policy.pdf',
    title: 'Acme Cloud Security & Privacy Policy',
    subtitle: 'Effective Date: January 1, 2026  |  Internal & Customer Reference',
    pages: [
      {
        sectionLabel: 'Section 1',
        heading: 'Scope, Data Collection, and Purpose',
        paragraphs: [
          'This Security and Privacy Policy governs how Acme Cloud Systems collects, processes, stores, and protects customer data across its hosted analytics platform, API endpoints, and support portals.',
          'We collect only the minimum personal information required to deliver contracted services: account holder names, verified business email addresses, role permissions, billing contact details, and workspace configuration logs. We do not sell customer data or use private workspace documents to train external foundation models.',
          'Workspace administrators retain full ownership and export rights over all uploaded files, reports, and structured records. Customers may designate authorized technical contacts to manage retention settings, identity federation, and audit exports.',
        ],
      },
      {
        sectionLabel: 'Section 2',
        heading: 'Encryption and Access Controls',
        paragraphs: [
          'All customer traffic between browsers, mobile applications, and Acme Cloud servers is encrypted in transit using TLS 1.3 with strict cipher suites and HSTS enforcement. Data stored at rest inside primary databases and object buckets is encrypted using AES-256 with customer-isolated envelope keys rotated automatically every 90 days.',
          'Production access follows the principle of least privilege. Employees must authenticate through hardware-backed multi-factor authentication (FIDO2 or WebAuthn) and receive time-bound approval from an engineering director before accessing diagnostic tooling.',
          'Role-based access controls separate billing administrators, workspace editors, and read-only auditors. Failed sign-in attempts trigger adaptive rate limiting and automatic session lockouts after ten consecutive invalid submissions.',
        ],
      },
      {
        sectionLabel: 'Section 3',
        heading: 'Data Retention and Deletion Schedule',
        paragraphs: [
          'Active customer workspace data is retained for the duration of the subscription term. Upon account termination or written deletion request from a workspace administrator, live customer records are locked immediately and permanently deleted from primary databases within 30 calendar days.',
          'Encrypted disaster-recovery backups containing customer snapshots are retained on a rolling schedule and permanently purged within 90 calendar days of termination. Security audit logs that exclude document contents are retained for 12 months to satisfy compliance verification obligations.',
          'Customers who require accelerated removal under regional privacy laws may submit a verified erasure ticket to privacy@acmecloud.example. We confirm completion of primary erasure in writing within 10 business days.',
        ],
      },
      {
        sectionLabel: 'Section 4',
        heading: 'Incident Response and Breach Notification',
        paragraphs: [
          'Acme Cloud operates a dedicated 24/7 security monitoring team that triages automated intrusion alerts, anomalous API usage, and dependency vulnerability disclosures. High-severity incidents initiate an immediate containment bridge led by the Chief Information Security Officer.',
          'In the event of a confirmed security breach affecting customer personal data, Acme Cloud notifies impacted workspace administrators without undue delay and no later than 72 hours after confirmation. Notifications include affected data categories, root-cause summary, containment steps taken, and recommended remediation actions.',
          'Following incident closure, a formal post-incident review document is distributed to affected enterprise customers within 14 calendar days, detailing preventive engineering safeguards added to prevent recurrence.',
        ],
      },
      {
        sectionLabel: 'Section 5',
        heading: 'Subprocessors and International Transfers',
        paragraphs: [
          'Acme Cloud engages a limited list of vetted cloud infrastructure and payment subprocessors located in the United States and the European Union. Every subprocessor undergoes annual SOC 2 Type II verification and signs binding data processing terms before handling customer information.',
          'Customers located in the European Economic Area or the United Kingdom are provided with Standard Contractual Clauses (SCCs) incorporating supplementary encryption controls. Enterprise plans may optionally pin primary document storage to Frankfurt (eu-central-1) or Virginia (us-east-1).',
          'We publish advance written notice at least 30 calendar days before onboarding any new subprocessor with access to customer content. Administrators may object in writing during that window to discuss reasonable alternatives.',
        ],
      },
    ],
  },
  {
    filename: 'Northwind_Master_Services_Agreement_2026.pdf',
    title: 'Northwind Master Services Agreement',
    subtitle: 'Agreement Reference: NW-MSA-2026  |  Standard Enterprise Terms',
    pages: [
      {
        sectionLabel: 'Article 1',
        heading: 'Scope of Services and Uptime SLA',
        paragraphs: [
          'Northwind Software agrees to furnish the cloud document indexing and reporting subscription described in each executed Order Form. Services are delivered on a continuous multi-tenant basis with scheduled maintenance windows announced at least five business days in advance.',
          'Northwind guarantees 99.9% monthly platform availability excluding approved maintenance and external network outages beyond Northwind\'s control. If monthly uptime falls below 99.9%, Customer may request a service credit equal to 5% of the monthly fee for each 0.1% shortfall, capped at 25% of that month.',
          'Service credits must be claimed in writing within 30 calendar days after the end of the impacted month and apply strictly toward future subscription renewals.',
        ],
      },
      {
        sectionLabel: 'Article 2',
        heading: 'Fees, Invoicing, and Payment Terms',
        paragraphs: [
          'Subscription fees are billed annually in advance according to the seat tiers specified in the applicable Order Form. All invoices are payable in US Dollars within 30 days of the invoice date (Net 30) via ACH transfer or approved corporate credit card.',
          'Overdue undisputed balances accrue interest at 1.0% per month or the maximum rate permitted by law, whichever is lower. Northwind will issue two written reminders before suspending non-essential API write access for accounts more than 45 days past due.',
          'Pricing for renewal terms may increase by no more than 5% year-over-year provided Northwind supplies written renewal notice at least 60 days prior to the expiration of the current term.',
        ],
      },
      {
        sectionLabel: 'Article 3',
        heading: 'Confidentiality and Intellectual Property',
        paragraphs: [
          'Each party agrees to safeguard the other party\'s confidential information using the same standard of care it applies to its own proprietary records, and never less than reasonable care. Confidentiality obligations survive termination for three years, except for trade secrets which remain protected indefinitely.',
          'Customer retains all right, title, and interest in Customer Data, uploaded PDF documents, and generated search exports. Northwind retains ownership of the underlying software platform, search algorithms, interface components, and aggregated de-identified telemetry.',
          'Nothing in this Agreement grants either party a trademark license or right to issue public press releases naming the other party without prior written approval.',
        ],
      },
      {
        sectionLabel: 'Article 4',
        heading: 'Limitation of Liability and Indemnification',
        paragraphs: [
          'Except for excluded claims, each party\'s aggregate liability arising out of or relating to this Agreement is capped at the total subscription fees paid or payable by Customer during the 12 months immediately preceding the event giving rise to the claim.',
          'Neither party is liable for indirect, incidental, punitive, or consequential damages, including lost profits or goodwill, even if advised of the possibility of such damages.',
          'Liability caps do not apply to breach of confidentiality obligations, willful misconduct, unpaid fee obligations, or third-party intellectual property indemnification claims covered under Section 4.3.',
        ],
      },
      {
        sectionLabel: 'Article 5',
        heading: 'Termination, Renewal, and Data Return',
        paragraphs: [
          'Either party may terminate this Agreement for cause if the other party commits a material breach and fails to cure that breach within 30 calendar days after receiving written notice describing the issue in reasonable detail.',
          'Either party may elect not to renew an expiring Order Form by giving written notice at least 30 calendar days before the renewal date. If Customer terminates due to Northwind\'s uncured material breach, Northwind refunds any prepaid unused subscription fees pro rata.',
          'For 30 calendar days following termination, Customer may export all workspace records and document indexes in standard PDF, JSON, or CSV formats at no extra charge. After that export window closes, Northwind deletes remaining production copies according to its retention schedule.',
        ],
      },
    ],
  },
];

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function renderSamplePdf(spec: SampleDocSpec): Promise<File> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612; // Letter width in pt
  const pageHeight = 792; // Letter height in pt
  const marginX = 56;

  for (let idx = 0; idx < spec.pages.length; idx += 1) {
    const pageSpec = spec.pages[idx];
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - 58;

    // Top document header bar
    page.drawText(spec.title.toUpperCase(), {
      x: marginX,
      y,
      size: 8.5,
      font: fontBold,
      color: rgb(0.32, 0.37, 0.45),
    });
    const pageLabel = `Page ${idx + 1} of ${spec.pages.length}`;
    const pageLabelWidth = fontRegular.widthOfTextAtSize(pageLabel, 8.5);
    page.drawText(pageLabel, {
      x: pageWidth - marginX - pageLabelWidth,
      y,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.42, 0.46, 0.54),
    });

    y -= 12;
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 0.75,
      color: rgb(0.84, 0.87, 0.91),
    });

    if (idx === 0) {
      y -= 38;
      page.drawText(spec.title, {
        x: marginX,
        y,
        size: 20,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 18;
      page.drawText(spec.subtitle, {
        x: marginX,
        y,
        size: 10,
        font: fontRegular,
        color: rgb(0.36, 0.42, 0.5),
      });
      y -= 34;
    } else {
      y -= 36;
    }

    // Section label & heading
    page.drawText(pageSpec.sectionLabel, {
      x: marginX,
      y,
      size: 10,
      font: fontBold,
      color: rgb(0.12, 0.25, 0.68),
    });
    y -= 20;

    page.drawText(pageSpec.heading, {
      x: marginX,
      y,
      size: 15,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 28;

    // Body paragraphs
    for (const para of pageSpec.paragraphs) {
      const lines = wrapText(para, 78);
      for (const line of lines) {
        page.drawText(line, {
          x: marginX,
          y,
          size: 11,
          font: fontRegular,
          color: rgb(0.15, 0.19, 0.26),
        });
        y -= 17;
      }
      y -= 14;
    }

    // Subtle footer divider & reference
    page.drawLine({
      start: { x: marginX, y: 54 },
      end: { x: pageWidth - marginX, y: 54 },
      thickness: 0.5,
      color: rgb(0.86, 0.89, 0.92),
    });
    page.drawText(spec.filename, {
      x: marginX,
      y: 38,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.57),
    });
    const footerNum = `${idx + 1}`;
    const footerNumWidth = fontBold.widthOfTextAtSize(footerNum, 8.5);
    page.drawText(footerNum, {
      x: pageWidth - marginX - footerNumWidth,
      y: 38,
      size: 8.5,
      font: fontBold,
      color: rgb(0.32, 0.37, 0.45),
    });
  }

  const pdfBytes = await pdfDoc.save();
  const safeBytes = new Uint8Array(pdfBytes);
  return new File([safeBytes], spec.filename, { type: 'application/pdf' });
}

export async function createSamplePdfFiles(): Promise<File[]> {
  return Promise.all(SAMPLE_DOCS.map((spec) => renderSamplePdf(spec)));
}
