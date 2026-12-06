import { describe, expect, it, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes } from "react-router";
import { server } from "../../test/mocks/server";
import { SUPABASE_URL } from "../../lib/supabaseUrl";
import { mockAuthSession } from "../../test/mockSession";
import { fakeSession, renderWithAuth } from "../../test/auth";
import { SessionView } from "./SessionView";

const ai = `${SUPABASE_URL}/functions/v1/learnora-ai`;

function mockQuestions(tag: string) {
  return JSON.stringify({
    questions: [
      {
        question: `${tag} Q1`,
        choices: ["A", "B", "C"],
        correctIndex: 0,
        topic: "Algebra",
      },
      {
        question: `${tag} Q2`,
        choices: ["A", "B", "C"],
        correctIndex: 1,
        topic: "Algebra",
      },
      {
        question: `${tag} Q3`,
        choices: ["A", "B", "C"],
        correctIndex: 2,
        topic: "Algebra",
      },
    ],
  });
}

describe("PracticeMode adaptive difficulty override", () => {
  beforeEach(() => {
    localStorage.clear();
    mockAuthSession("user-1");
  });

  it("reads initial difficulty from URL and regenerates with student override", async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    let call = 0;

    server.use(
      http.post(ai, async ({ request }) => {
        const body = (await request.json()) as { history?: Array<{ content: string }> };
        requests.push(body.history?.[0]?.content ?? "");
        call += 1;
        return HttpResponse.json({ text: mockQuestions(call === 1 ? "Initial" : "HardSet") });
      }),
    );

    renderWithAuth(
      <MemoryRouter initialEntries={["/study/new?mode=practice&topic=Algebra&difficulty=foundation"]}>
        <Routes>
          <Route path="/study/:sessionId" element={<SessionView />} />
        </Routes>
      </MemoryRouter>,
      { session: fakeSession() },
    );

    expect(await screen.findByText("Initial Q1")).toBeInTheDocument();
    const select = screen.getByLabelText("Practice difficulty") as HTMLSelectElement;
    expect(select.value).toBe("foundation");
    expect(requests[0]).toMatch(/Easy/i);

    await user.selectOptions(select, "challenging");
    await waitFor(() => expect(screen.getByText("HardSet Q1")).toBeInTheDocument());
    expect(select.value).toBe("challenging");
    expect(requests[1]).toMatch(/Hard/i);
  });

  it("skips uncalibrated bankFirst for banked topics when difficulty=foundation and preserves difficulty across redirect & reload", async () => {
    const requests: string[] = [];
    let bankQueried = false;

    server.use(
      http.get(`${SUPABASE_URL}/rest/v1/question_bank`, () => {
        bankQueried = true;
        return HttpResponse.json([
          {
            id: "qb-hi",
            spec_key: "aqa-bio-8461",
            topic_ref: "4.1.3.2",
            tier: "Higher",
            question: "Uncalibrated higher-tier question?",
            choices: ["A", "B", "C"],
            correct_index: 0,
          },
        ]);
      }),
      http.post(ai, async ({ request }) => {
        const body = (await request.json()) as { history?: Array<{ content: string }> };
        requests.push(body.history?.[0]?.content ?? "");
        return HttpResponse.json({ text: mockQuestions("FoundationBio") });
      }),
    );

    const first = renderWithAuth(
      <MemoryRouter initialEntries={["/study/new?mode=practice&topic=Osmosis&difficulty=foundation"]}>
        <Routes>
          <Route path="/study/:sessionId" element={<SessionView />} />
        </Routes>
      </MemoryRouter>,
      { session: fakeSession() },
    );

    expect(await screen.findByText("FoundationBio Q1")).toBeInTheDocument();
    expect(bankQueried).toBe(false);
    expect(requests[0]).toMatch(/Easy/i);

    const savedId = JSON.parse(localStorage.getItem("learnora_study_sessions") || "[]")[0]?.id as string;
    expect(savedId).toBeTruthy();
    first.unmount();

    // Simulate browser reload at the redirected /study/<id>?mode=practice URL (without ?difficulty=).
    renderWithAuth(
      <MemoryRouter initialEntries={[`/study/${savedId}?mode=practice`]}>
        <Routes>
          <Route path="/study/:sessionId" element={<SessionView />} />
        </Routes>
      </MemoryRouter>,
      { session: fakeSession() },
    );

    expect(await screen.findByText("FoundationBio Q1")).toBeInTheDocument();
    expect((screen.getByLabelText("Practice difficulty") as HTMLSelectElement).value).toBe("foundation");
    expect(requests).toHaveLength(1);
  });
});
