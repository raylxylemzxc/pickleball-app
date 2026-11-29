"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

type DayHours = { isClosed: boolean; opensAt: string; closesAt: string };
type WeekRow = { weekday: number; opens_at: string | null; closes_at: string | null; is_closed: boolean };

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const closedWeek = () => dayNames.map(() => ({ isClosed: true, opensAt: "06:00", closesAt: "22:00" }));
const newWeekDefaults = () => dayNames.map(() => ({ isClosed: false, opensAt: "06:00", closesAt: "22:00" }));

function getCurrentWeekStart() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value ?? 0);
  const date = new Date(Date.UTC(value("year"), value("month") - 1, value("day"), 12));
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date;
}

function dateKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function displayRange(weekStart: Date) {
  const end = new Date(weekStart);
  end.setUTCDate(end.getUTCDate() + 6);
  const formatter = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  return `${formatter.format(weekStart)} - ${formatter.format(end)}`;
}

export function FutureWeekScheduler({ courtId, courtName }: { courtId: string | null; courtName: string }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [hours, setHours] = useState<DayHours[]>(newWeekDefaults());
  const [hasOverride, setHasOverride] = useState(false);
  const [repeatWeekly, setRepeatWeekly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const weekStart = getCurrentWeekStart();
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
      const rows = overrideResult.data as WeekRow[] | null;
      setHasOverride(!!rows?.length);
      const repeat = courtResult.data?.schedule_repeats_weekly ?? false;
      setRepeatWeekly(repeat);
      const defaults = repeat ? recurringResult.data as WeekRow[] | null : null;
      setHours(rows?.length ? dayNames.map((_, day) => {
        const row = rows.find(item => item.weekday === day);
        return row ? { isClosed: row.is_closed, opensAt: row.opens_at?.slice(0, 5) ?? "06:00", closesAt: row.closes_at?.slice(0, 5) ?? "22:00" } : closedWeek()[day];
      }) : defaults?.length ? dayNames.map((_, day) => {
        const row = defaults.find(item => item.weekday === day);
        return row ? { isClosed: row.is_closed, opensAt: row.opens_at?.slice(0, 5) ?? "06:00", closesAt: row.closes_at?.slice(0, 5) ?? "22:00" } : closedWeek()[day];
      }) : newWeekDefaults());
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [courtId, weekOffset, weekStartKey]);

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
    const rows = hours.map((item, weekday) => ({
      court_id: courtId,
      week_start: weekStartKey,
      weekday,
      opens_at: item.isClosed ? null : item.opensAt,
      closes_at: item.isClosed ? null : item.closesAt,
      is_closed: item.isClosed,
    }));
    const supabase = createClient();
    let saveError = (await supabase.from("court_weekly_overrides").upsert(rows, { onConflict: "court_id,week_start,weekday" })).error;
    if (!saveError && weekOffset === 0) {
      if (repeatWeekly) {
        const recurringRows = hours.map((item, weekday) => ({ court_id: courtId, weekday, opens_at: item.isClosed ? null : item.opensAt, closes_at: item.isClosed ? null : item.closesAt, is_closed: item.isClosed }));
        saveError = (await supabase.from("court_weekly_hours").upsert(recurringRows, { onConflict: "court_id,weekday" })).error;
      } else {
        saveError = (await supabase.from("court_weekly_hours").delete().eq("court_id", courtId)).error;
      }
    }
    if (!saveError && weekOffset === 0) {
      const { error: repeatError } = await supabase.from("courts").update({ schedule_repeats_weekly: repeatWeekly }).eq("id", courtId);
      saveError = repeatError;
    }
    setSaving(false);
    if (saveError) setError(saveError.message);
    else {
      setHasOverride(true);
      setMessage(weekOffset === 0 && repeatWeekly ? "This week is saved and will repeat weekly." : `Schedule saved for ${weekOffset === 0 ? "this week" : weekOffset === 1 ? "next week" : `the week of ${displayRange(weekStart)}`}.`);
    }
  }

  async function clearWeek() {
    if (!courtId) return;
    setSaving(true);
    setError("");
    setMessage("");
    const { error: deleteError } = await createClient().from("court_weekly_overrides").delete().eq("court_id", courtId).eq("week_start", weekStartKey);
    setSaving(false);
    if (deleteError) setError(deleteError.message);
    else {
      setHasOverride(false);
      if (repeatWeekly) {
        const { data } = await createClient().from("court_weekly_hours").select("weekday,opens_at,closes_at,is_closed").eq("court_id", courtId);
        const recurringRows = data as WeekRow[] | null;
        setHours(recurringRows?.length ? dayNames.map((_, day) => {
          const row = recurringRows.find(item => item.weekday === day);
          return row ? { isClosed: row.is_closed, opensAt: row.opens_at?.slice(0, 5) ?? "06:00", closesAt: row.closes_at?.slice(0, 5) ?? "22:00" } : closedWeek()[day];
        }) : newWeekDefaults());
      } else setHours(newWeekDefaults());
      setMessage(repeatWeekly ? "This week now uses the repeating schedule." : "This week schedule was cleared.");
    }
  }

  return <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-accent">{courtName}</p><h2 className="mt-2 text-xl font-extrabold">Set court hours</h2><p className="mt-1 text-sm leading-6 text-muted">Hours apply to this court for the selected week. You can optionally repeat this schedule every week.</p></div><div className="flex items-center gap-2"><Button type="button" variant="outline" size="sm" disabled={weekOffset <= 0} onClick={() => setWeekOffset(value => Math.max(0, value - 1))}>←</Button><Button type="button" variant="outline" size="sm" disabled={!courtId} onClick={() => setWeekOffset(value => value + 1)}>→</Button></div></div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-chocolate-wash px-4 py-3"><p className="text-sm font-bold text-chocolate-ink">{weekOffset === 0 ? `This week · ${displayRange(weekStart)}` : `Week of ${displayRange(weekStart)}`}</p><span className="text-xs font-semibold text-hellblau-deep">{weekOffset === 0 ? repeatWeekly ? "Repeats weekly" : "One-time schedule" : hasOverride ? "Custom schedule" : repeatWeekly ? "Repeating schedule" : "No schedule yet"}</span></div>
    {weekOffset === 0 && <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface p-4"><input type="checkbox" checked={repeatWeekly} onChange={event => { setRepeatWeekly(event.target.checked); setMessage(""); }} className="mt-0.5 size-4 accent-hellblau-deep"/><span><span className="block text-sm font-bold">Repeat this schedule weekly</span><span className="mt-1 block text-xs leading-5 text-muted">When enabled, these hours will also apply to future weeks without a custom schedule.</span></span></label>}
    <div className="space-y-3">{dayNames.map((day, index) => <div key={day} className="grid gap-3 rounded-xl border border-line bg-paper/60 p-3 sm:grid-cols-[minmax(7rem,1fr)_auto_minmax(8rem,1fr)_minmax(8rem,1fr)] sm:items-center"><span className="text-sm font-semibold">{day}</span><label className="flex items-center gap-2 text-xs font-medium text-muted"><input type="checkbox" checked={hours[index].isClosed} disabled={loading || !courtId} onChange={event => updateDay(index, { isClosed: event.target.checked })} className="size-4 accent-hellblau-deep"/>Closed</label><label className="text-xs font-semibold text-muted">Opens<input type="time" step="3600" disabled={loading || !courtId || hours[index].isClosed} value={hours[index].opensAt} onChange={event => updateDay(index, { opensAt: event.target.value })} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink disabled:bg-paper"/></label><label className="text-xs font-semibold text-muted">Closes<input type="time" step="3600" disabled={loading || !courtId || hours[index].isClosed} value={hours[index].closesAt} onChange={event => updateDay(index, { closesAt: event.target.value })} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink disabled:bg-paper"/></label></div>)}</div>
    {error && <p role="alert" className="mt-3 text-sm font-medium text-danger">{error}</p>}{message && <p role="status" className="mt-3 text-sm font-medium text-hellblau-deep">{message}</p>}
    <div className="mt-4 flex flex-wrap items-center gap-3"><Button type="button" disabled={saving || loading || !courtId} onClick={saveWeek}>{saving ? "Saving…" : weekOffset === 0 ? "Save this week" : weekOffset === 1 ? "Save next week’s schedule" : "Save schedule"}</Button>{hasOverride && <Button type="button" variant="outline" disabled={saving || loading || !courtId} onClick={clearWeek}>{repeatWeekly ? "Use repeating schedule" : weekOffset === 1 ? "Clear next week" : weekOffset === 0 ? "Clear this week" : "Clear schedule"}</Button>}</div>
    <p className="mt-3 text-xs leading-5 text-muted">Saving a week makes its hours available to players when your venue is published. No separate weekly publish step is needed.</p>
  </section>;
}
