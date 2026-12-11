// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOwnerAuth } from "@/hooks/use-owner-auth";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(), signUp: vi.fn(), from: vi.fn(), update: vi.fn(), updateProfile: vi.fn(),
  router: { replace: vi.fn() }, params: new URLSearchParams(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, useSearchParams: () => mocks.params }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { signInWithPassword: mocks.signIn, signUp: mocks.signUp },
    from: (table: string) => {
      mocks.from(table);
      return { update: (values: object) => { mocks.update(values); return { eq: mocks.updateProfile }; } };
    },
  }),
}));

const event = { preventDefault: () => {} } as FormEvent<HTMLFormElement>;
const failed = { data: { user: null, session: null }, error: { message: "Invalid login credentials" } };
const signedIn = { data: { user: { id: "u1", user_metadata: {} }, session: {} }, error: null };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const render = () => renderHook(() => useOwnerAuth()).result;
type Result = ReturnType<typeof render>;
/** Submits twice in the same tick, before React can re-render with `busy`. */
function submitTwice(result: Result) {
  let first!: Promise<void>;
  let second!: Promise<void>;
  act(() => {
    first = result.current.handleSubmit(event);
    second = result.current.handleSubmit(event);
  });
  return { first, second };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.params = new URLSearchParams();
});
afterEach(cleanup);

function fill(result: Result) {
  act(() => {
    result.current.setName("Test Player");
    result.current.setEmail("player@example.test");
    result.current.setPassword("not-a-real-password");
  });
}

describe("Supabase calls", () => {
  it("signs in with the entered email and password", async () => {
    mocks.signIn.mockResolvedValue(failed);
    const result = render();
    fill(result);
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signIn).toHaveBeenCalledWith({ email: "player@example.test", password: "not-a-real-password" });
  });

  it("signs up as a player and saves that user's profile", async () => {
    mocks.params = new URLSearchParams("mode=signup");
    mocks.signUp.mockResolvedValue(signedIn);
    mocks.updateProfile.mockResolvedValue({ error: null });
    const result = render();
    fill(result);
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signUp).toHaveBeenCalledWith({
      email: "player@example.test", password: "not-a-real-password",
      options: { data: { full_name: "Test Player", role: "player" } },
    });
    expect(mocks.from).toHaveBeenCalledWith("profiles");
    expect(mocks.update).toHaveBeenCalledWith({ role: "player", full_name: "Test Player" });
    expect(mocks.updateProfile).toHaveBeenCalledWith("id", "u1");
  });
});

describe("submission lock", () => {
  it("sends one request for rapid duplicate submissions, including after a re-render", async () => {
    const request = deferred<typeof failed>();
    mocks.signIn.mockReturnValue(request.promise);
    const result = render();
    const { first, second } = submitTwice(result);
    expect(result.current.busy).toBe(true);
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
    await act(async () => { request.resolve(failed); await Promise.all([first, second]); });
    expect(result.current.busy).toBe(false);
    expect(result.current.error).toBe("Invalid login credentials");
  });

  it("is released after an error result", async () => {
    mocks.signIn.mockResolvedValue(failed);
    const result = render();
    await act(() => result.current.handleSubmit(event));
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signIn).toHaveBeenCalledTimes(2);
  });

  it("is released when the request throws", async () => {
    mocks.signIn.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(failed);
    const result = render();
    await act(() => expect(result.current.handleSubmit(event)).rejects.toThrow("offline"));
    expect(result.current.busy).toBe(false);
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signIn).toHaveBeenCalledTimes(2);
  });

  it("is released after a successful sign in, which still redirects once", async () => {
    mocks.params = new URLSearchParams("next=%2Fbookings");
    mocks.signIn.mockResolvedValue(signedIn);
    const result = render();
    const { first, second } = submitTwice(result);
    await act(() => Promise.all([first, second]));
    expect(mocks.router.replace).toHaveBeenCalledTimes(1);
    expect(mocks.router.replace).toHaveBeenCalledWith("/bookings");
    expect(result.current.busy).toBe(false);
  });

  it("calls onAuthenticated once, without redirecting, as on owner setup", async () => {
    const onAuthenticated = vi.fn();
    mocks.signIn.mockResolvedValue(signedIn);
    const { result } = renderHook(() => useOwnerAuth(onAuthenticated));
    const { first, second } = submitTwice(result);
    await act(() => Promise.all([first, second]));
    expect(onAuthenticated).toHaveBeenCalledTimes(1);
    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
  });

  it("is released after sign up asks for email confirmation", async () => {
    mocks.params = new URLSearchParams("mode=signup");
    mocks.signUp.mockResolvedValue({ data: { user: { id: "u1" }, session: null }, error: null });
    mocks.signIn.mockResolvedValue(failed);
    const result = render();
    await act(() => result.current.handleSubmit(event));
    expect(result.current.notice).toContain("Check your email");
    expect(result.current.busy).toBe(false);
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
  });

  it("is released when the new account's profile cannot be saved", async () => {
    mocks.params = new URLSearchParams("mode=signup");
    mocks.signUp.mockResolvedValue(signedIn);
    mocks.updateProfile.mockResolvedValue({ error: { message: "denied" } });
    const result = render();
    await act(() => result.current.handleSubmit(event));
    expect(result.current.error).toContain("denied");
    expect(result.current.busy).toBe(false);
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signUp).toHaveBeenCalledTimes(2);
  });

  it("stays held while a new account's profile is being saved", async () => {
    const update = deferred<{ error: null }>();
    mocks.params = new URLSearchParams("mode=signup");
    mocks.signUp.mockResolvedValue(signedIn);
    mocks.updateProfile.mockReturnValue(update.promise);
    const result = render();
    let first!: Promise<void>;
    await act(async () => { first = result.current.handleSubmit(event); });
    await act(() => result.current.handleSubmit(event));
    expect(mocks.signUp).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);
    await act(async () => { update.resolve({ error: null }); await first; });
    expect(result.current.busy).toBe(false);
  });
});
