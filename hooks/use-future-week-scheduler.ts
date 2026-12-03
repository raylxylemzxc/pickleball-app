"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type DayHours = { isClosed: boolean; opensAt: string; closesAt: string };
type WeekRow = { weekday: number; opens_at: string | null; closes_at: string | null; is_closed: boolean };

export const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const closedWeek = () => dayNames.map(() => ({ isClosed: true, opensAt: "06:00", closesAt: "22:00" }));
const newWeekDefaults = () => dayNames.map(() => ({ isClosed: false, opensAt: "06:00", closesAt: "22:00" }));

function currentWeekStart() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value ?? 0);
  const date = new Date(Date.UTC(value("year"), value("month") - 1, value("day"), 12));
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date;
}

function dateKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function displayWeekRange(weekStart: Date) {
  const end = new Date(weekStart);
  end.setUTCDate(end.getUTCDate() + 6);
  const formatter = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  return `${formatter.format(weekStart)} - ${formatter.format(end)}`;
}

function mapRows(rows: WeekRow[] | null | undefined, fallback: DayHours[]) {
  if (!rows?.length) return fallback;
  return dayNames.map((_, day) => {
    const row = rows.find(item => item.weekday === day);
    return row ? { isClosed: row.is_closed, opensAt: row.opens_at?.slice(0, 5) ?? "06:00", closesAt: row.closes_at?.slice(0, 5) ?? "22:00" } : closedWeek()[day];
  });
}

export function useFutureWeekScheduler(courtId: string | null) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [hours, setHours] = useState<DayHours[]>(newWeekDefaults());
  const [hasOverride, setHasOverride] = useState(false);
  const [repeatWeekly, setRepeatWeekly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const weekStart = currentWeekStart();
  weekStart.setUTCDate(weekStart.getUTCDate() + weekOffset * 7);
  const weekStartKey = dateKey(weekStart);

  useEffect(() => {
    setMessage("");
    setError("");
    if (!courtId) {
      setHasOverride(false);
      setHours(newWeekDefaults());
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const supabase = createClient();
    void Promise.all([
      supabase.from("court_weekly_overrides").select("weekday,opens_at,closes_at,is_closed").eq("court_id", courtId).eq("week_start", weekStartKey),
      supabase.from("court_weekly_hours").select("weekday,opens_at,closes_at,is_closed").eq("court_id", courtId),
      supabase.from("courts").select("schedule_repeats_weekly").eq("id", courtId).single(),
    ]).then(([overrideResult, recurringResult, courtResult]) => {
      if (cancelled) return;
      const queryError = overrideResult.error ?? recurringResult.error ?? courtResult.error;
      if (queryError) setError(queryError.message);
      const overrides = overrideResult.data as WeekRow[] | null;
      const repeat = courtResult.data?.schedule_repeats_weekly ?? false;
      setHasOverride(!!overrides?.length);
      setRepeatWeekly(repeat);
      setHours(mapRows(overrides, repeat ? mapRows(recurringResult.data as WeekRow[] | null, newWeekDefaults()) : newWeekDefaults()));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [courtId, weekStartKey]);

  function updateDay(day: number, changes: Partial<DayHours>) {
    setHours(current => current.map((item, index) => index === day ? { ...item, ...changes } : item));
    setMessage("");
  }

  async function saveWeek() {
    if (!courtId) return;
    if (hours.some(item => !item.isClosed && (!item.opensAt || !item.closesAt || item.opensAt === item.closesAt))) {
      setError("Opening and closing times must be different. An earlier closing time means the following day.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    const rows = hours.map((item, weekday) => ({ court_id: courtId, week_start: weekStartKey, weekday, opens_at: item.isClosed ? null : item.opensAt, closes_at: item.isClosed ? null : item.closesAt, is_closed: item.isClosed }));
    const supabase = createClient();
    let saveError = (await supabase.from("court_weekly_overrides").upsert(rows, { onConflict: "court_id,week_start,weekday" })).error;
    if (!saveError && weekOffset === 0) {
      if (repeatWeekly) {
        const recurringRows = hours.map((item, weekday) => ({ court_id: courtId, weekday, opens_at: item.isClosed ? null : item.opensAt, closes_at: item.isClosed ? null : item.closesAt, is_closed: item.isClosed }));
        saveError = (await supabase.from("court_weekly_hours").upsert(recurringRows, { onConflict: "court_id,weekday" })).error;
      } else saveError = (await supabase.from("court_weekly_hours").delete().eq("court_id", courtId)).error;
      if (!saveError) saveError = (await supabase.from("courts").update({ schedule_repeats_weekly: repeatWeekly }).eq("id", courtId)).error;
    }
    setSaving(false);
    if (saveError) setError(saveError.message);
    else {
      setHasOverride(true);
      setMessage(weekOffset === 0 && repeatWeekly ? "This week is saved and will repeat weekly." : `Schedule saved for ${weekOffset === 0 ? "this week" : weekOffset === 1 ? "next week" : `the week of ${displayWeekRange(weekStart)}`}.`);
    }
  }

  async function clearWeek() {
    if (!courtId) return;
    setSaving(true);
    setError("");
    setMessage("");
    const supabase = createClient();
    const { error: deleteError } = await supabase.from("court_weekly_overrides").delete().eq("court_id", courtId).eq("week_start", weekStartKey);
    if (deleteError) {
      setSaving(false);
      setError(deleteError.message);
      return;
    }
    setHasOverride(false);
    if (repeatWeekly) {
      const { data } = await supabase.from("court_weekly_hours").select("weekday,opens_at,closes_at,is_closed").eq("court_id", courtId);
      setHours(mapRows(data as WeekRow[] | null, newWeekDefaults()));
    } else setHours(newWeekDefaults());
    setMessage(repeatWeekly ? "This week now uses the repeating schedule." : "This week schedule was cleared.");
    setSaving(false);
  }

  return { weekOffset, setWeekOffset, weekStart, hours, hasOverride, repeatWeekly, setRepeatWeekly, loading, saving, message, setMessage, error, updateDay, saveWeek, clearWeek };
}
