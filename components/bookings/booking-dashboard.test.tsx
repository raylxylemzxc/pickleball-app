// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingDashboard } from "@/components/bookings/booking-dashboard";
import type { ManagedBooking } from "@/hooks/use-booking-dashboard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));

const booking = (starts_at: string, status = "confirmed"): ManagedBooking => ({
  id: "b1", court_name: "Court 1", venue_id: "v1", venue_name: "Test venue", venue_address: "Cordova", player_name: "Player",
  starts_at, ends_at: starts_at, total_amount_php: 100, status, created_at: starts_at,
});
const soon = "2026-12-11T18:00:00+08:00";
const later = "2026-12-11T21:00:00+08:00";
const contact = { name: "Alex Owner", phone: "0917 123 4567" };
const cancelButton = () => screen.queryByRole("button", { name: "Cancel booking" });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-11T12:00:00+08:00"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("BookingDashboard cancellation", () => {
  it("explains why a player cannot cancel and how to reach the venue", () => {
    render(<BookingDashboard initialBookings={[booking(soon)]} ownerMode={false} venueContact={contact} />);
    expect(cancelButton()).toBeNull();
    expect(screen.getByText("Cancellation closed")).toBeTruthy();
    expect(screen.getByText(/within 8 hours of the start time/)).toBeTruthy();
    expect(screen.getByText(/contact Alex Owner at/)).toBeTruthy();
    expect(screen.getByRole("link", { name: contact.phone }).getAttribute("href")).toBe("tel:09171234567");
  });

  it.each([
    [undefined, "please contact the venue."],
    [{ name: "Alex Owner", phone: null }, "please contact Alex Owner."],
  ])("falls back when contact details are missing", (venueContact, text) => {
    const { container } = render(<BookingDashboard initialBookings={[booking(soon)]} ownerMode={false} venueContact={venueContact} />);
    expect(container.textContent).toContain(text);
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
  });

  it("shows a player the deadline while cancellation is open", () => {
    render(<BookingDashboard initialBookings={[booking(later)]} ownerMode={false} venueContact={contact} />);
    expect(cancelButton()).toBeTruthy();
    expect(screen.getByText(/You can cancel until .*Dec 11.*1:00/)).toBeTruthy();
    expect(screen.queryByText("Cancellation closed")).toBeNull();
  });

  it("lets the owner cancel inside the cutoff without player messages", () => {
    render(<BookingDashboard initialBookings={[booking(soon)]} ownerMode />);
    expect(cancelButton()).toBeTruthy();
    expect(screen.queryByText("Cancellation closed")).toBeNull();
    expect(screen.queryByText(/You can cancel until/)).toBeNull();
  });

  it.each([
    ["a started booking", booking("2026-12-11T12:00:00+08:00")],
    ["a cancelled booking", booking(soon, "cancelled")],
    ["a completed booking", booking(soon, "completed")],
  ])("shows neither button nor notice for %s", (_, item) => {
    render(<BookingDashboard initialBookings={[item]} ownerMode={false} venueContact={contact} />);
    expect(cancelButton()).toBeNull();
    expect(screen.queryByText("Cancellation closed")).toBeNull();
  });
});
