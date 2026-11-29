export const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof weekdays)[number];
export type OperatingHours = { open: string; close: string } | null;
export type WeeklySchedule = Record<Weekday, OperatingHours>;
export type CourtWeekOverride = {
  court_id: string;
  week_start: string;
  weekday: number;
  opens_at: string | null;
  closes_at: string | null;
  is_closed: boolean;
};

export type Court = {
  id: string;
  name: string;
  barangay: string;
  streetAddress: string;
  courtCount: number;
  courtUnits: { id: string; name: string; hourlyRatePhp?: number }[];
  surface: string;
  setting: "Indoor" | "Outdoor" | "Covered outdoor";
  hourlyRatePhp: number;
  description: string;
  distance: string;
};

export type CourtOwner = {
  fullName: string;
  businessName: string;
  phone: string;
};
