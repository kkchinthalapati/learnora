import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "../test/mocks/server";
import { SUPABASE_URL } from "../lib/supabase";
import { mockAuthSession, mockNoAuthSession } from "../test/mockSession";
import { tasksApi } from "./tasks";
import { taskFixtures } from "../test/mocks/handlers";

describe("tasksApi", () => {
  beforeEach(() => {
    mockAuthSession("user-1");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches tasks scoped to the current user, ordered by id", async () => {
    let capturedUrl: URL | undefined;
    server.use(
      http.get(`${SUPABASE_URL}/rest/v1/tasks`, ({ request }) => {
        capturedUrl = new URL(request.url);
        return HttpResponse.json(taskFixtures);
      }),
    );

    const tasks = await tasksApi.fetch();

    expect(tasks).toEqual(taskFixtures);
    expect(capturedUrl?.searchParams.get("user_id")).toBe("eq.user-1");
    expect(capturedUrl?.searchParams.get("order")).toBe("id.asc");
  });

  it("throws instead of returning [] when the fetch fails", async () => {
    server.use(
      http.get(`${SUPABASE_URL}/rest/v1/tasks`, () =>
        HttpResponse.json({ message: "permission denied" }, { status: 403 }),
      ),
    );

    await expect(tasksApi.fetch()).rejects.toThrow("permission denied");
  });

  it("throws when there is no authenticated session", async () => {
    mockNoAuthSession();
    await expect(tasksApi.fetch()).rejects.toThrow("Not authenticated");
  });

  it("adds a task scoped to the current user with is_done defaulted false", async () => {
    let capturedBody: Record<string, unknown>[] | undefined;
    server.use(
      http.post(`${SUPABASE_URL}/rest/v1/tasks`, async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>[];
        return new HttpResponse(null, { status: 201 });
      }),
    );

    await tasksApi.add("Read chapter 5", "2026-08-10");

    expect(capturedBody).toEqual([
      {
        text: "Read chapter 5",
        is_done: false,
        user_id: "user-1",
        due_date: "2026-08-10",
      },
    ]);
  });

  it("toggles is_done to the opposite of the current status", async () => {
    let capturedBody: Record<string, unknown> | undefined;
    let capturedUrl: URL | undefined;
    server.use(
      http.patch(`${SUPABASE_URL}/rest/v1/tasks`, async ({ request }) => {
        capturedUrl = new URL(request.url);
        capturedBody = (await request.json()) as Record<string, unknown>;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await tasksApi.toggle(1, false);
    expect(capturedUrl?.searchParams.get("id")).toBe("eq.1");
    expect(capturedUrl?.searchParams.get("user_id")).toBe("eq.user-1");
    expect(capturedBody).toEqual({ is_done: true });
  });

  it("deletes a task by id", async () => {
    let capturedUrl: URL | undefined;
    server.use(
      http.delete(`${SUPABASE_URL}/rest/v1/tasks`, ({ request }) => {
        capturedUrl = new URL(request.url);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await tasksApi.delete(1);
    expect(capturedUrl?.searchParams.get("id")).toBe("eq.1");
    expect(capturedUrl?.searchParams.get("user_id")).toBe("eq.user-1");
  });

  it("updates task text", async () => {
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch(`${SUPABASE_URL}/rest/v1/tasks`, async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await tasksApi.updateText(1, "Updated text");
    expect(capturedBody).toEqual({ text: "Updated text" });
  });

  it("caps a renamed task at the same length as a new one", async () => {
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch(`${SUPABASE_URL}/rest/v1/tasks`, async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await tasksApi.updateText(1, "x".repeat(5000));
    expect((capturedBody?.text as string).length).toBe(300);
  });

  it("clears the due date when passed an empty string", async () => {
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch(`${SUPABASE_URL}/rest/v1/tasks`, async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await tasksApi.updateDueDate(1, "");
    expect(capturedBody).toEqual({ due_date: null });
  });

  it("falls back cleanly if tasks.misconception_id column is absent and surfaces friendly duplicate error", async () => {
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(`${SUPABASE_URL}/rest/v1/tasks`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>[];
        bodies.push(body[0]);
        if ("misconception_id" in body[0]) {
          return HttpResponse.json(
            { code: "PGRST204", message: "Could not find the 'misconception_id' column" },
            { status: 400 },
          );
        }
        return HttpResponse.json(null, { status: 201 });
      }),
    );

    await tasksApi.add("Check back: Osmosis", "2026-12-08", "m-1");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toHaveProperty("misconception_id", "m-1");
    expect(bodies[1]).not.toHaveProperty("misconception_id");

    server.use(
      http.post(`${SUPABASE_URL}/rest/v1/tasks`, () =>
        HttpResponse.json({ code: "23505", message: "duplicate key value" }, { status: 409 }),
      ),
    );
    await expect(tasksApi.add("Check back: Osmosis", "2026-12-08", "m-1")).rejects.toThrow(
      "This check-back is already in your tasks.",
    );
  });

  it("marks open linked misconception tasks done on check-back completion", async () => {
    let capturedUrl: URL | undefined;
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch(`${SUPABASE_URL}/rest/v1/tasks`, async ({ request }) => {
        capturedUrl = new URL(request.url);
        capturedBody = (await request.json()) as Record<string, unknown>;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await tasksApi.completeByMisconception("m-1");
    expect(capturedUrl?.searchParams.get("user_id")).toBe("eq.user-1");
    expect(capturedUrl?.searchParams.get("misconception_id")).toBe("eq.m-1");
    expect(capturedUrl?.searchParams.get("is_done")).toBe("eq.false");
    expect(capturedBody).toEqual({ is_done: true });
  });
});
