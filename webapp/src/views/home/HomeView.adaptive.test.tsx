import { describe, expect, it, beforeEach, vi } from "vitest";
import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "../../test/mocks/server";
import { SUPABASE_URL } from "../../lib/supabaseUrl";
import { mockAuthSession } from "../../test/mockSession";
import { fakeSession, renderWithAuth } from "../../test/auth";
import { HomeView } from "./HomeView";

vi.mock("../../context/timer", () => ({
  useTimer: () => ({ completedFocus: null, dismissCompletedFocus: () => {} }),
}));

const rest = (path: string) => `${SUPABASE_URL}/rest/v1/${path}`;

describe("HomeView adaptive learning feed", () => {
  beforeEach(() => {
    mockAuthSession("user-1");
  });

  it("does not show empty recommendation feed when a student has no evidence", async () => {
    renderWithAuth(<HomeView />, { session: fakeSession() }, { withRouter: true });
    expect(await screen.findByText(/today/i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Your next best step" })).not.toBeInTheDocument();
  });

  it("renders Your next best step and Needs attention with factual explanation from real evidence", async () => {
    server.use(
      http.get(rest("misconceptions"), () =>
        HttpResponse.json([
          {
            id: "m-rep",
            subject: "Maths",
            concept: "Equivalent fractions",
            concept_key: "equivalent fractions",
            summary: "Adds numerator and denominator",
            status: "open",
            severity: "moderate",
            origin_tool: "quiz",
            times_observed: 2,
            times_corrected: 0,
            first_seen_at: "2026-12-01T10:00:00Z",
            last_seen_at: "2026-12-02T10:00:00Z",
            resolved_at: null,
            repaired_at: null,
            retest_due_at: null,
            reappeared_count: 0,
            excluded_question_keys: [],
          },
        ]),
      ),
    );

    renderWithAuth(<HomeView />, { session: fakeSession() }, { withRouter: true });
    expect(await screen.findByRole("heading", { name: "Your next best step" })).toBeInTheDocument();
    expect(screen.getByText(/Clear up Equivalent fractions/)).toBeInTheDocument();
    expect(screen.getByText(/Why this recommendation:/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Needs attention" })).toBeInTheDocument();
  });
});
