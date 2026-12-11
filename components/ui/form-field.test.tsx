// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FormField, TextInput } from "@/components/ui/form-field";

afterEach(cleanup);

// FormField is shared with the owner setup form, which passes no `hintId`.
describe("FormField", () => {
  it("leaves the required asterisk out of the name but keeps it visible", () => {
    render(<FormField label="Phone number" required><TextInput required /></FormField>);
    expect(screen.getByRole("textbox", { name: "Phone number" })).toHaveProperty("required", true);
    expect(screen.getByText("*").getAttribute("aria-hidden")).toBe("true");
  });

  it("exposes a hint with an ID as the description, not part of the name", () => {
    render(<FormField label="Password" hint="At least 8 characters" hintId="hint" required><TextInput aria-describedby="hint" /></FormField>);
    expect(screen.getByRole("textbox", { name: "Password", description: "At least 8 characters" })).toBeTruthy();
  });

  it("keeps a hint without an ID in the name, as before", () => {
    render(<FormField label="Hourly rate" hint="₱"><TextInput /></FormField>);
    expect(screen.getByRole("textbox", { name: /^Hourly rate\s*₱$/ })).toBeTruthy();
    expect(screen.getByText("₱").hasAttribute("aria-hidden")).toBe(false);
  });
});
