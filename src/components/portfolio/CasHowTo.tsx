/**
 * Getting the statement, for someone who has never asked for one. Steps
 * follow the CAMS "CAS - CAMS+KFintech" form, which covers funds serviced
 * by both registrars (nearly every Indian mutual fund).
 */
import { ExternalLink } from 'lucide-react';

const CAMS_CAS = 'https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement';

export function CasHowTo() {
  return (
    <section className="card card-pad howto" aria-label="How to get your statement">
      <h2 style={{ fontSize: 18 }}>Get your statement in about 2 minutes</h2>
      <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>
        A CAS (Consolidated Account Statement) lists every mutual fund you hold, across all fund houses. It is free.
      </p>
      <ol className="howto-steps">
        <li>
          <strong>Open the CAMS statement page.</strong>{' '}
          <a href={CAMS_CAS} target="_blank" rel="noreferrer">
            camsonline.com, CAS - CAMS+KFintech <ExternalLink size={12} style={{ verticalAlign: -1 }} />
          </a>
        </li>
        <li>
          <strong>Choose “Detailed”</strong> (it includes your purchase history, which unlocks your yearly return and
          the tax planner). Leave the date as today and pick “Transacted folios and folios with balance”.
        </li>
        <li>
          <strong>Enter the email you gave your fund houses</strong>, then make up a password for the PDF: 8 to 15
          characters, starting with a letter, with a capital letter, a number and one of @ # $ * _ . Note it down.
        </li>
        <li>
          <strong>Check that inbox.</strong> The statement usually arrives within a few minutes as a PDF. Drop it below
          and type the password you made up. It is read on this device and never uploaded.
        </li>
      </ol>
      <p className="muted" style={{ fontSize: 13 }}>
        Already get a monthly CAS from NSDL or CDSL by email? That works too; its password is your PAN in capitals
        followed by your date of birth (for example ABCDE1234F01011990).
      </p>
    </section>
  );
}
