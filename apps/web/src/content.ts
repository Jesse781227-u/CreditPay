import { BASE_SPENDING_LIMIT_NAIRA, LAUNCH_AREA_NAME, PLACES_PER_INVITE } from "@creditpay/shared";

/**
 * Facts and promises shown on the site, kept in one file so legal and compliance can review them together.
 * Anything left empty stays hidden on the page until it's filled in.
 */
export const COMPANY = {
  /** Registered company name, e.g. "CreditPay Technologies Ltd". */
  legalName: "",
  /** CAC registration number, e.g. "RC 1234567". */
  rcNumber: "",
  registeredAddress: "",
  /** Only set true once FCCPC registration as a digital lender is granted. */
  fccpcRegistered: false,
  fccpcStatement: "",
  supportEmail: "",
  /** International format without +, e.g. "2348031234567". */
  supportWhatsApp: "",
  termsUrl: "",
  privacyUrl: "",
};

/** The company's pitch description, as the boss wrote it (word order smoothed). Used on the home page and in share/search text. */
export const PITCH =
  "CreditPay is an expense wallet that lets verified salaried individuals buy everyday essentials now from approved vendors and pay later, within 30 days.";

/** Every approved member starts here. */
export const SPENDING = {
  baseLimit: `₦${new Intl.NumberFormat("en-NG").format(BASE_SPENDING_LIMIT_NAIRA)}`,
};

export const LAUNCH = {
  /** Where CreditPay opens first. Only addresses here can join for now. */
  region: LAUNCH_AREA_NAME,
  /** e.g. "March 2027". Empty: the FAQ says we'll email 48 hours before. */
  month: "",
  /** Neighbourhoods opening first, e.g. ["Bodija", "Ring Road", "Yaba"]. Empty: not shown. */
  firstAreas: [] as string[],
};

/**
 * The invite reward. Place in line only: no credit-limit promise until legal approves exact amounts and
 * conditions (FCCPC digital lending rules require promotional claims to be factual and not misleading).
 */
export const REWARD = {
  placesPerInvite: PLACES_PER_INVITE,
  short: `Each friend who joins with your code moves you ${PLACES_PER_INVITE} places up the line.`,
  why: "We open CreditPay to the front of the line first.",
};

/**
 * TODO(compliance): confirm this before launch. It must match what the identity check actually stores.
 */
export const ID_DATA_PROMISE =
  "We use your BVN and NIN only to confirm it's you. They're encrypted and never shown in the app or to stores.";
