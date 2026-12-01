import { callGeminiAPI, sanitizePromptInput } from "@/lib/ai/aiClient";

export interface TalentMatchCandidate {
  id: string;
  fullName: string;
  headline: string;
  skills: string[];
  yearsExperience: number;
  hourlyRate: string;
  availability: string;
  industryFocus?: string[];
  remotePreference?: string;
  isVerified: boolean;
  portfolioCount: number;
}

export interface EvaluatedTalentMatch {
  talentId: string;
  matchScore: number;
  matchingSkills: string[];
  missingSkills: string[];
  budgetCompatibility: "compatible" | "premium" | "flexible";
  availabilityCompatibility: "available" | "limited" | "unavailable";
  explanation: string;
  source: "deterministic" | "ai_enhanced";
}

function parseNumericRate(rateStr: string | number | null | undefined): number | null {
  if (typeof rateStr === "number") return Number.isFinite(rateStr) ? rateStr : null;
  if (!rateStr) return null;
  const match = String(rateStr).replace(/,/g, "").match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
}

/**
 * Deterministic, transparent talent matching score (Module 13).
 * Scores strictly from defined criteria: required skills overlap, experience,
 * availability, budget fit, and verification status. Never uses protected attributes
 * and never invents skills.
 */
export function evaluateTalentMatches(params: {
  requiredSkills: string[];
  preferredExperienceYears?: number;
  maxHourlyBudget?: number;
  candidates: TalentMatchCandidate[];
}): EvaluatedTalentMatch[] {
  const reqSkillsNorm = params.requiredSkills.map((s) => s.trim().toLowerCase()).filter(Boolean);

  return params.candidates
    .map((candidate) => {
      const candSkillsLower = candidate.skills.map((s) => s.trim().toLowerCase());
      const matchingSkills = params.requiredSkills.filter((req) =>
        candSkillsLower.some((cs) => cs.includes(req.toLowerCase()) || req.toLowerCase().includes(cs))
      );
      const missingSkills = params.requiredSkills.filter(
        (req) => !matchingSkills.includes(req)
      );

      // 1. Skill overlap (up to 55 pts)
      const skillRatio = reqSkillsNorm.length > 0 ? matchingSkills.length / reqSkillsNorm.length : 0.6;
      const skillScore = Math.round(skillRatio * 55);

      // 2. Experience relevance (up to 20 pts)
      const targetExp = params.preferredExperienceYears || 5;
      const expScore = Math.min(20, Math.round((Math.min(candidate.yearsExperience, targetExp + 3) / targetExp) * 16));

      // 3. Availability compatibility (up to 15 pts)
      const availLower = (candidate.availability || "").toLowerCase();
      let availabilityCompatibility: "available" | "limited" | "unavailable" = "limited";
      let availScore = 8;
      if (availLower.includes("available") && !availLower.includes("unavailable")) {
        availabilityCompatibility = "available";
        availScore = 15;
      } else if (availLower.includes("unavailable") || availLower.includes("booked")) {
        availabilityCompatibility = "unavailable";
        availScore = 2;
      }

      // 4. Budget & portfolio verification bonus (up to 10 pts)
      const rateNum = parseNumericRate(candidate.hourlyRate);
      let budgetCompatibility: "compatible" | "premium" | "flexible" = "flexible";
      if (params.maxHourlyBudget && rateNum) {
        budgetCompatibility = rateNum <= params.maxHourlyBudget ? "compatible" : "premium";
      } else if (rateNum) {
        budgetCompatibility = "compatible";
      }

      const trustScore = (candidate.isVerified ? 5 : 0) + (candidate.portfolioCount > 0 ? 5 : 0);
      const matchScore = Math.min(100, Math.max(10, skillScore + expScore + availScore + trustScore));

      const explanationParts: string[] = [];
      if (matchingSkills.length > 0) {
        explanationParts.push(`Matches ${matchingSkills.length}/${reqSkillsNorm.length || 1} required skills (${matchingSkills.join(", ")})`);
      } else if (reqSkillsNorm.length > 0) {
        explanationParts.push("No direct overlap on required skills; transferable discipline background");
      }
      explanationParts.push(`${candidate.yearsExperience} yrs documented experience`);
      explanationParts.push(`Availability: ${candidate.availability || "Unspecified"}`);
      if (candidate.isVerified) explanationParts.push("Verified KRAFTYN status");

      return {
        talentId: candidate.id,
        matchScore,
        matchingSkills,
        missingSkills,
        budgetCompatibility,
        availabilityCompatibility,
        explanation: explanationParts.join(" · "),
        source: "deterministic" as const,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}

/**
 * AI Proposal Assistant (Module 14).
 * Produces editable draft cover letter, suggested milestones, questions, and missing-info warnings.
 * Never invents qualifications and never auto-submits.
 */
export async function generateProposalDraft(params: {
  opportunityTitle: string;
  opportunityDescription: string;
  requiredSkills: string[];
  budgetRange: string;
  talentName: string;
  talentHeadline: string;
  talentSkills: string[];
  yearsExperience: number;
  portfolioTitles: string[];
  proposedBudget?: string;
  deliveryTime?: string;
}) {
  const overlappingSkills = params.requiredSkills.filter((req) =>
    params.talentSkills.some((ts) => ts.toLowerCase().includes(req.toLowerCase()) || req.toLowerCase().includes(ts.toLowerCase()))
  );

  const missingWarnings: string[] = [];
  if (!params.talentSkills.length) missingWarnings.push("Your profile has no listed skills yet; add relevant skills before applying.");
  if (!params.portfolioTitles.length) missingWarnings.push("No portfolio case studies attached; linking relevant past work increases acceptance.");
  if (!params.proposedBudget) missingWarnings.push("Specify a proposed budget so the company can evaluate cost alignment.");

  const hasProvider = Boolean(
    (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "your_gemini_api_key_here") ||
      process.env.OPENROUTER_API_KEY
  );

  if (hasProvider) {
    const prompt = `You are KRAFTYN Proposal Assistant. Help this specialist draft a truthful, high-impact proposal.
STRICT RULE: NEVER invent skills, degrees, clients, or experience not listed below.
<opportunity>
  <title>${sanitizePromptInput(params.opportunityTitle)}</title>
  <description>${sanitizePromptInput(params.opportunityDescription)}</description>
  <budget>${sanitizePromptInput(params.budgetRange)}</budget>
</opportunity>
<talent>
  <name>${sanitizePromptInput(params.talentName)}</name>
  <headline>${sanitizePromptInput(params.talentHeadline)}</headline>
  <skills>${sanitizePromptInput(params.talentSkills.join(", "))}</skills>
  <experience_years>${params.yearsExperience}</experience_years>
  <portfolio>${sanitizePromptInput(params.portfolioTitles.join("; "))}</portfolio>
</opportunity_preferences>
  <proposed_budget>${sanitizePromptInput(params.proposedBudget || "To be confirmed")}</proposed_budget>
  <delivery_time>${sanitizePromptInput(params.deliveryTime || "4-6 weeks")}</delivery_time>
</opportunity_preferences>

Return JSON:
{
  "coverLetterDraft": "...",
  "experienceHighlights": ["...", "..."],
  "suggestedMilestones": [{"title": "...", "deliverable": "...", "estimate": "..."}],
  "questionsForCompany": ["...", "..."]
}`;

    const aiRes = await callGeminiAPI(prompt, { responseMimeType: "application/json", temperature: 0.2 });
    if (aiRes.ok && aiRes.data) {
      try {
        const parsed = JSON.parse(aiRes.data);
        return {
          ...parsed,
          missingWarnings,
          source: aiRes.source,
          aiNotice: "AI-assisted draft based strictly on your verified profile. Review and edit before submitting.",
        };
      } catch {
        // Fall through to deterministic structure
      }
    }
  }

  return {
    coverLetterDraft: `Hello,\n\nI am writing to submit my proposal for "${params.opportunityTitle}". With ${params.yearsExperience} years of experience as ${params.talentHeadline || "a Creative Specialist"}, I bring hands-on capability across ${overlappingSkills.length > 0 ? overlappingSkills.join(", ") : params.talentSkills.slice(0, 4).join(", ") || "your required project scope"}.\n\n${params.portfolioTitles.length > 0 ? `Relevant past engagements from my portfolio include: ${params.portfolioTitles.slice(0, 3).join(", ")}. ` : ""}I recommend structuring delivery around clear milestone checkpoints so your team can review and approve every stage transparently.\n\nLooking forward to discussing your goals.\n\nBest regards,\n${params.talentName}`,
    experienceHighlights: [
      `${params.yearsExperience} years in ${params.talentHeadline || "specialized design & direction"}`,
      overlappingSkills.length > 0
        ? `Direct skill match: ${overlappingSkills.join(", ")}`
        : `Core strengths: ${params.talentSkills.slice(0, 3).join(", ") || "Update skills in profile"}`,
      ...(params.portfolioTitles.slice(0, 2).map((p) => `Portfolio case study: ${p}`)),
    ],
    suggestedMilestones: [
      { title: "Discovery & Strategic Alignment", deliverable: "Scope brief, audit & creative direction", estimate: "Week 1" },
      { title: "Core Concept & System Architecture", deliverable: "Primary design concepts & interactive review", estimate: "Weeks 2-3" },
      { title: "Refinement & Final Handoff", deliverable: "Production files, guidelines & IP transfer", estimate: "Final Week" },
    ],
    questionsForCompany: [
      "Who are the primary stakeholders responsible for milestone sign-off?",
      "Are there existing brand guidelines, technical constraints, or legacy assets to incorporate?",
    ],
    missingWarnings,
    source: "heuristic",
    aiNotice: "Deterministic proposal scaffold generated from your database profile. Review and customize before submitting.",
  };
}

/**
 * AI Opportunity Brief Generator (Module 15).
 * Turns a rough company idea into a structured opportunity brief.
 * Never invents budgets or binding promises.
 */
export async function generateOpportunityBriefDraft(params: {
  roughIdea: string;
  requiredSkills: string[];
  expectedResults?: string;
  duration?: string;
}) {
  const hasProvider = Boolean(
    (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "your_gemini_api_key_here") ||
      process.env.OPENROUTER_API_KEY
  );

  if (hasProvider) {
    const prompt = `You are KRAFTYN Opportunity Architect. Structure this rough project idea into a crisp enterprise creative opportunity brief.
STRICT RULE: Do NOT invent budgets or make binding promises on behalf of the company.
<idea>${sanitizePromptInput(params.roughIdea)}</idea>
<skills>${sanitizePromptInput(params.requiredSkills.join(", "))}</skills>
<results>${sanitizePromptInput(params.expectedResults || "")}</results>
<duration>${sanitizePromptInput(params.duration || "")}</duration>

Return JSON:
{
  "title": "...",
  "description": "...",
  "requiredSkills": ["..."],
  "preferredSkills": ["..."],
  "responsibilities": ["..."],
  "expectedDeliverables": ["..."],
  "screeningQuestions": ["..."],
  "suggestedMilestones": ["..."]
}`;

    const aiRes = await callGeminiAPI(prompt, { responseMimeType: "application/json", temperature: 0.2 });
    if (aiRes.ok && aiRes.data) {
      try {
        const parsed = JSON.parse(aiRes.data);
        return {
          ...parsed,
          source: aiRes.source,
          aiNotice: "AI-generated brief draft. Please review, confirm your budget, and approve before publishing.",
        };
      } catch {
        // Fallback
      }
    }
  }

  const cleanIdea = params.roughIdea.trim() || "Brand & Digital Experience Mandate";
  const skillsList = params.requiredSkills.length > 0 ? params.requiredSkills : ["Brand Strategy", "Visual Identity", "UI/UX Architecture"];

  return {
    title: cleanIdea.length > 64 ? `${cleanIdea.slice(0, 60)}...` : cleanIdea,
    description: `We are seeking an experienced specialist or creative lead to execute: ${cleanIdea}.\n\n${params.expectedResults ? `Target Outcomes: ${params.expectedResults}\n\n` : ""}Engagement Duration: ${params.duration || "To be finalized with selected candidate"}.`,
    requiredSkills: skillsList,
    preferredSkills: ["Enterprise Design Systems", "Executive Stakeholder Presentations"],
    responsibilities: [
      "Lead discovery workshops and define strategic creative direction",
      "Execute core design deliverables across agreed milestone checkpoints",
      "Incorporate stakeholder feedback and document final handoff specifications",
    ],
    expectedDeliverables: [
      "Strategic Brief & Creative Direction Deck",
      "Core Design System / Production Assets",
      "Final Source Files & Documentation",
    ],
    screeningQuestions: [
      "Which 1–2 case studies from your portfolio best demonstrate experience with a similar mandate?",
      "What is your availability over the next 4–8 weeks, and how do you structure milestone reviews?",
    ],
    suggestedMilestones: [
      "Phase 1: Discovery & Audit",
      "Phase 2: Core Concept Delivery",
      "Phase 3: Final Polish & Handoff",
    ],
    source: "heuristic",
    aiNotice: "Deterministic brief scaffold. Review all fields and specify your own budget range before publishing.",
  };
}
