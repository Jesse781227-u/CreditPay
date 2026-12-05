import { sql } from "drizzle-orm";
import type { Deps } from "../config";
import { userId } from "./waitlist";

/* Location report for staff: where members live, and who brings others. */

/** "Verified" means the email is confirmed. Phone checks are off for the MVP. */
const VERIFIED = sql.raw(`count(email_verified_at)`);

type Row = Record<string, unknown>;
const num = (value: unknown) => Number(value ?? 0);

export async function waitlistSummary(deps: Deps) {
  const db = deps.db;
  const [[totals], [push], byState, byCity, byArea, byDay, topReferrers, bySalary] = await Promise.all([
    db.all<Row>(sql`
      select count(*) as members,
             count(email_verified_at) as emailVerified,
             count(phone_verified_at) as phoneVerified,
             ${VERIFIED} as verified,
             count(referred_by_id) as referred,
             count(email_opt_out_at) as emailOptOuts,
             count(*) filter (where geo_country is not null and geo_country <> 'NG') as outsideNigeria
      from waitlist_members`),
    db.all<Row>(sql`select count(distinct member_id) as members from push_subscriptions where disabled_at is null`),
    db.all<Row>(sql`
      select state, count(*) as members, ${VERIFIED} as verified
      from waitlist_members group by state order by members desc, state`),
    db.all<Row>(sql`
      select state, city, count(*) as members, ${VERIFIED} as verified
      from waitlist_members group by state, city order by members desc, city limit 50`),
    db.all<Row>(sql`
      select state, city, area, count(*) as members, ${VERIFIED} as verified
      from waitlist_members group by state, city, area order by members desc, area limit 100`),
    // Lagos is UTC+1 all year.
    db.all<Row>(sql`
      select strftime('%Y-%m-%d', created_at / 1000, 'unixepoch', '+1 hour') as day, count(*) as members
      from waitlist_members group by day order by day`),
    db.all<Row>(sql`
      select r.full_name as name, r.referral_code as code, r.member_no as member_no, r.public_id as public_id, r.state as state, r.city as city,
             count(m.email_verified_at) as joined, count(m.id) - count(m.email_verified_at) as pending,
             max(m.email_verified_at) as reached
      from waitlist_members m join waitlist_members r on r.id = m.referred_by_id
      group by r.id order by joined desc, reached asc, r.member_no limit 50`),
    db.all<Row>(sql`
      select salary_range as salary, count(*) as members, ${VERIFIED} as verified
      from waitlist_members group by salary_range`),
  ]);

  return {
    totals: {
      members: num(totals?.members),
      emailVerified: num(totals?.emailVerified),
      phoneVerified: num(totals?.phoneVerified),
      verified: num(totals?.verified),
      referred: num(totals?.referred),
      emailOptOuts: num(totals?.emailOptOuts),
      outsideNigeria: num(totals?.outsideNigeria),
      pushSubscribers: num(push?.members),
    },
    byState: byState.map((row) => ({ state: String(row.state), members: num(row.members), verified: num(row.verified) })),
    byCity: byCity.map((row) => ({ state: String(row.state), city: String(row.city), members: num(row.members), verified: num(row.verified) })),
    byArea: byArea.map((row) => ({
      state: String(row.state),
      city: String(row.city),
      area: String(row.area),
      members: num(row.members),
      verified: num(row.verified),
    })),
    bySalary: bySalary.map((row) => ({ salary: String(row.salary), members: num(row.members), verified: num(row.verified) })),
    byDay: byDay.map((row) => ({ day: String(row.day), members: num(row.members) })),
    topReferrers: topReferrers.map((row) => ({
      name: String(row.name),
      code: String(row.code),
      userId: userId(row.public_id as string | null),
      state: String(row.state),
      city: String(row.city),
      joined: num(row.joined),
      pending: num(row.pending),
    })),
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Stop spreadsheet apps from running a cell as a formula. Phone numbers like +234... stay.
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && !/^[+-]?\d+$/.test(text))) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const iso = (ms: unknown) => (ms === null || ms === undefined ? null : new Date(Number(ms)).toISOString());

export async function waitlistCsv(deps: Deps): Promise<string> {
  const rows = await deps.db.all<Row>(sql`
    select m.created_at, m.member_no, m.public_id, m.full_name, m.email, m.phone, m.address, m.state, m.city, m.area, m.salary_range, m.marketing_opt_in,
           m.geo_country, m.geo_region, m.geo_city,
           m.email_verified_at, m.phone_verified_at, m.referral_code, r.referral_code as referred_by,
           (select count(*) from waitlist_members x where x.referred_by_id = m.id) as referrals,
           m.email_opt_out_at
    from waitlist_members m left join waitlist_members r on r.id = m.referred_by_id
    order by m.created_at`);
  const columns: [string, (row: Row) => unknown][] = [
    ["joined_at", (row) => iso(row.created_at)],
    ["user_id", (row) => userId(row.public_id as string | null)],
    ["full_name", (row) => row.full_name],
    ["email", (row) => row.email],
    ["phone", (row) => row.phone],
    ["location", (row) => row.address],
    ["state", (row) => row.state],
    ["city", (row) => row.city],
    ["area", (row) => row.area],
    ["salary_range", (row) => row.salary_range],
    ["news_opt_in", (row) => (row.marketing_opt_in ? "yes" : "no")],
    ["ip_country", (row) => row.geo_country],
    ["ip_region", (row) => row.geo_region],
    ["ip_city", (row) => row.geo_city],
    ["email_verified_at", (row) => iso(row.email_verified_at)],
    ["phone_verified_at", (row) => iso(row.phone_verified_at)],
    ["referral_code", (row) => row.referral_code],
    ["referred_by", (row) => row.referred_by],
    ["referrals", (row) => row.referrals],
    ["email_opt_out_at", (row) => iso(row.email_opt_out_at)],
  ];
  return [columns.map(([name]) => name).join(","), ...rows.map((row) => columns.map(([, get]) => csvCell(get(row))).join(","))].join(
    "\r\n",
  );
}
