import { portfolioQA, type PortfolioQAItem } from "../feeders/ai-feeder-predata.js";

export { portfolioQA };
export type { PortfolioQAItem };

function cleanQuery(text: string): string {
  return (text || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface FeederMatch {
  id: number;
  question: string;
  answer: string;
  durationMs: number;
}

// Distinct loading duration for each predefined Q&A (all up to 5 seconds)
export const QUESTION_DURATIONS: Record<number, number> = {
  1: 2400, // Q1 (Why hire): ~2.4s
  2: 1800, // Q2 (Kind of designer / strengths): ~1.8s
  3: 3500, // Q3 (Starlfinx experience & contributions): ~3.5s (longer detailed breakdown)
  4: 3100, // Q4 (Impactful projects): ~3.1s
  5: 3700, // Q5 (Problem solving & product thinking): ~3.7s
  6: 2500, // Q6 (AI in design workflows): ~2.5s
  7: 2100, // Q7 (Collaborate with engineers): ~2.1s
};

/**
 * Direct lookup to find exact answer details and distinct duration from portfolioQA
 */
export function getFeederAnswerDetails(query: string): FeederMatch | null {
  if (!query || typeof query !== "string") return null;
  const clean = cleanQuery(query);
  if (!clean) return null;

  // 1. Direct match with question string
  for (const item of portfolioQA) {
    if (cleanQuery(item.question) === clean) {
      return {
        ...item,
        durationMs: QUESTION_DURATIONS[item.id] || 2500,
      };
    }
  }

  // 2. High-precision semantic intent matching for the 7 official suggested questions
  // Q1: Why should we hire him for a Product Designer role?
  if (
    clean.includes("why should we hire") ||
    clean.includes("why hire him") ||
    clean.includes("why hire avinash") ||
    clean === "why should we hire him for a product designer role"
  ) {
    return { ...portfolioQA[0], durationMs: QUESTION_DURATIONS[1] };
  }

  // Q2: What kind of designer is he and what are his core strengths?
  if (
    clean.includes("what kind of designer") ||
    clean.includes("what are his core strengths") ||
    clean.includes("core strengths as a designer") ||
    clean === "what kind of designer is he and what are his core strengths"
  ) {
    return { ...portfolioQA[1], durationMs: QUESTION_DURATIONS[2] };
  }

  // Q3: Can you summarize his experience at Starlfinx Fintech and key contributions?
  if (
    (clean.includes("summarize his experience at starlfinx") ||
      clean.includes("experience at starlfinx fintech and key contributions") ||
      clean.includes("experience at starlfinx fintech") ||
      clean === "can you summarize his experience at starlfinx fintech and key contributions") &&
    !clean.includes("before") &&
    !clean.includes("prior") &&
    !clean.includes("other than")
  ) {
    return { ...portfolioQA[2], durationMs: QUESTION_DURATIONS[3] };
  }

  // Q4: Show me his most impactful projects and what he achieved.
  if (
    clean.includes("most impactful projects and what he achieved") ||
    clean.includes("show me his most impactful projects") ||
    clean.includes("his most impactful projects and what he achieved") ||
    clean === "show me his most impactful projects and what he achieved"
  ) {
    return { ...portfolioQA[3], durationMs: QUESTION_DURATIONS[4] };
  }

  // Q5: How does he approach problem-solving and product thinking?
  if (
    clean.includes("approach problem solving and product thinking") ||
    clean.includes("how does he approach problem solving") ||
    clean.includes("approach problem solving") ||
    clean === "how does he approach problem solving and product thinking"
  ) {
    return { ...portfolioQA[4], durationMs: QUESTION_DURATIONS[5] };
  }

  // Q6: What is his experience with AI in design workflows and products?
  if (
    clean.includes("experience with ai in design workflows") ||
    clean.includes("ai in design workflows and products") ||
    clean.includes("his experience with ai in design workflows") ||
    clean === "what is his experience with ai in design workflows and products"
  ) {
    return { ...portfolioQA[5], durationMs: QUESTION_DURATIONS[6] };
  }

  // Q7: How does he collaborate with engineers and product teams?
  if (
    clean.includes("collaborate with engineers and product teams") ||
    clean.includes("how does he collaborate with engineers") ||
    clean.includes("collaborating with engineers and product teams") ||
    clean === "how does he collaborate with engineers and product teams"
  ) {
    return { ...portfolioQA[6], durationMs: QUESTION_DURATIONS[7] };
  }

  return null;
}

/**
 * Direct lookup to find exact answer from portfolioQA
 */
export function findFeederAnswer(query: string): string | null {
  const match = getFeederAnswerDetails(query);
  return match ? match.answer : null;
}

/**
 * Complete official resume data for AI grounding
 */
export const RESUME_KNOWLEDGE_CONTEXT = `
OFFICIAL RESUME OF AVINASH SHAJAN (December 2026, Dubai version). This is the source of truth.

CONTACT & LOCATION:
• Name: Avinash Shajan
• Title: Product Designer | UX Research | Enterprise & Fintech
• Based in: Dubai, United Arab Emirates
• Phone: +971 504039349
• Email: avinashts1122@gmail.com
• LinkedIn: linkedin.com/in/avinashshajan
• Portfolio website: www.avinashshajan.online

PROFESSIONAL SUMMARY:
Product Designer with 5+ years of professional experience across digital product development, including 2+ years specializing in UX Research and Product Design. Specializes in fintech, SaaS, e-commerce and enterprise platforms, with a focus on simplifying complex workflows, improving usability and designing intuitive user experiences. Currently at Starlfinx, shaping end-to-end product experiences across a growing fintech ecosystem through research, strategy and design validation.

KEY RESULTS (at Starlfinx):
• 25% improvement in onboarding completion (owned onboarding UX: registration, verification and KYC)
• 35% reduction in task completion time (streamlined payment flows, simplified navigation, validated through usability testing)
• 40% fewer user errors (clearer interfaces and simplified payment flows)
• 30% improvement in transaction-tracking task success (clearer payment status indicators, structured transaction histories, better transaction visibility)

EXPERIENCE:
1. Product Designer | Starlfinx Fintech Technology | Chennai, India and Dubai, UAE (onsite) | July 2025 - Present
   (Confirmed by Avinash: his title is Product Designer and he started in July 2025. The PDF resume lists "UX Designer, November 2025"; use Product Designer and July 2025.)
   • Worked on end-to-end product design and UX research for Starlfinx's fintech ecosystem across Phase 1 in Chennai, India, and Phase 2 onsite in Dubai, UAE.
   • Owned end-to-end onboarding UX, including registration, verification and KYC, simplifying workflows and document submission to improve onboarding completion by 25%.
   • Reduced task completion time by 35% by streamlining payment flows and simplifying navigation through usability testing.
   • Minimized user errors by 40% through clearer interfaces and simplified payment flows.
   • Improved transaction-tracking task success by 30% through clearer payment status indicators, structured transaction histories and improved transaction visibility.
   • Influenced product direction by identifying user pain points, evaluating feature priorities and aligning product decisions with business goals.
   • Contributed to a multi-product fintech ecosystem spanning digital payments, digital wallets, card management and financial services across B2B and B2C user segments.
   • Established consistent interaction patterns and reusable design components across fintech products, improving experience consistency and simplifying design-to-development handoff.

2. Software Engineer | Metric Tree Labs Pvt Ltd | Kochi, India | May 2024 - January 2025
   • Contributed to the development of e-commerce, live-streaming and AI-powered platforms, translating product requirements into functional, scalable solutions.
   • Collaborated with cross-functional teams to refine feature requirements, resolve user-facing issues and improve product functionality.
   • Used engineering expertise to understand technical constraints, system workflows and implementation feasibility, bridging product requirements and development execution.

3. Full-Stack Developer | TechWyse IT Solutions Pvt Ltd | Kochi, India | February 2022 - March 2024
   • Developed and maintained web-based CRM, sales and e-commerce applications, translating business requirements into functional product features.
   • Collaborated with cross-functional teams to implement features, troubleshoot application issues and improve system functionality.
   • Built hands-on expertise in Node.js, Express.js, TypeScript and database technologies, developing a strong understanding of application architecture and technical feasibility.

SKILLS:
• Product & Strategy: Product Strategy, Product Thinking, Systems Thinking, Problem Framing, Enterprise SaaS, Data-informed Design, Product Discovery.
• Design Craft: UX Research, Interaction Design, Information Architecture, User Flows, Wireframing & Prototyping, Design Systems, Usability Testing, UX Writing, Design Validation.
• Tools & AI Workflows: AI-native and human-in-the-loop workflows, Figma, Framer, Claude, MCP and Agentic AI.

EDUCATION:
• NIAT (NxtWave of Innovation in Advanced Technologies), Telangana, India | 2020 - 2021
• Bachelor of Commerce, Kannur University, Kannur, Kerala | 2016 - 2020

CERTIFICATIONS & LEARNING:
• NIAT (NxtWave of Innovation in Advanced Technologies): IRC Certified (2021)
• Tute Dude: Master Advanced UI UX Designing (2025)
• Domestika: Digital Accessibility As A Mindset (2026)
`;

/**
 * Complete knowledge representation combining official portfolio QA pairs and verified resume data
 */
export const FEEDER_KNOWLEDGE_CONTEXT = `
AUTHORITATIVE RESUME & PORTFOLIO DATA FOR AVINASH SHAJAN:

${RESUME_KNOWLEDGE_CONTEXT}

==================================================

APPROVED ANSWERS TO COMMON QUESTIONS (written by Avinash). Use them for how he works and thinks. If any date, number, title or contact detail in them differs from the resume above, the resume is correct: use the resume's figures.

${portfolioQA
  .map(
    (item) => `[QUESTION ${item.id}]: ${item.question}
[ANSWER ${item.id}]:
${item.answer}`
  )
  .join("\n\n==================================================\n\n")}
`;

/**
 * Intelligent synthesis function that crafts accurate answers directly from Avinash's
 * real resume and portfolio data for any query.
 */
export function generateGroundedResumeAnswer(query: string): string {
  const clean = cleanQuery(query);

  // 1. Greetings & assistant identity
  if (
    clean === "hi" ||
    clean === "hello" ||
    clean === "hey" ||
    clean === "help" ||
    clean.startsWith("hi ") ||
    clean.startsWith("hello ") ||
    clean.startsWith("hey ") ||
    clean.includes("good morning") ||
    clean.includes("good afternoon") ||
    clean.includes("good evening") ||
    clean.includes("how are you") ||
    clean.includes("who are you") ||
    clean.includes("what are you") ||
    clean.includes("what can you do") ||
    clean.includes("help me")
  ) {
    return `Hi there! I'm **Avinash's AI assistant**. Ask me anything about his work:

• **His role at Starlfinx** in Dubai, designing a fintech ecosystem (payments, wallets, cards).
• **Results**, like a **25% lift in onboarding completion** and **40% fewer user errors**.
• **His path** from full-stack developer to product designer.
• **How to reach him** or book a session.

Or pick one of the suggested questions below!`;
  }

  // 2. Appreciation & Thanks
  if (
    clean.includes("thank you") ||
    clean.includes("thanks") ||
    clean.includes("awesome") ||
    clean.includes("great job") ||
    clean.includes("appreciate it")
  ) {
    return `You're very welcome! If there's anything else you'd like to explore about Avinash's design philosophy, featured fintech case studies, or booking a 1:1 session, feel free to ask!`;
  }

  // 3. Availability, hiring & relocation
  if (
    clean.includes("available") ||
    clean.includes("looking for a job") ||
    clean.includes("open to work") ||
    clean.includes("open to new opportunities") ||
    clean.includes("full time") ||
    clean.includes("freelance") ||
    clean.includes("contract") ||
    clean.includes("relocate") ||
    clean.includes("relocation") ||
    clean.includes("remote") ||
    clean.includes("salary") ||
    clean.includes("notice period") ||
    clean.includes("join immediately") ||
    clean.includes("hiring")
  ) {
    return `Avinash is a **Product Designer based in Dubai**, focused on fintech, SaaS, e-commerce and enterprise products.

For current availability, role fit or terms, the best way is to reach him directly:

• **Email:** avinashts1122@gmail.com
• **Phone:** +971 504039349
• **LinkedIn:** linkedin.com/in/avinashshajan
• **Portfolio:** www.avinashshajan.online`;
  }

  // 4. Who is Avinash / overview
  if (
    clean.includes("who is avinash") ||
    clean.includes("about avinash") ||
    clean.includes("tell me about avinash") ||
    clean.includes("tell me about him") ||
    clean.includes("tell me about yourself") ||
    clean.includes("bio") ||
    clean.includes("introduce") ||
    clean.includes("summary") ||
    clean.includes("overview")
  ) {
    return `**Avinash Shajan** is a **Product Designer based in Dubai** (UX Research, Enterprise & Fintech), with **5+ years** in digital product development, including **2+ years** focused on UX research and product design.

He's currently at **Starlfinx Fintech Technology**, shaping end-to-end experiences across a growing fintech ecosystem: digital payments, wallets, card management and financial services, for both B2B and B2C users.

Before design, he worked as a **Software Engineer** and **Full-Stack Developer**, so he understands how products are actually built. Want to hear about the results of his work at Starlfinx?`;
  }

  // 5. Current role & Starlfinx
  if (
    clean.includes("starlfinx") ||
    clean.includes("current role") ||
    clean.includes("current job") ||
    clean.includes("current company") ||
    clean.includes("currently working") ||
    clean.includes("where does he work") ||
    clean.includes("where is he working")
  ) {
    return `Avinash has been a **Product Designer at Starlfinx Fintech Technology** since **July 2025**, across Phase 1 in Chennai and Phase 2 **onsite in Dubai**.

• **Onboarding:** owned registration, verification and KYC UX, improving onboarding completion by **25%**.
• **Payments:** streamlined payment flows and navigation, cutting task completion time by **35%**.
• **Fewer mistakes:** clearer interfaces reduced user errors by **40%**.
• **Transaction tracking:** clearer status indicators and histories improved task success by **30%**.
• **Product direction:** identified user pain points and helped prioritize features against business goals.
• **Consistency:** set up shared interaction patterns and reusable components, simplifying developer handoff.`;
  }

  // 6. Education & certifications
  if (
    clean.includes("education") ||
    clean.includes("college") ||
    clean.includes("degree") ||
    clean.includes("university") ||
    clean.includes("study") ||
    clean.includes("studied") ||
    clean.includes("qualification") ||
    clean.includes("certification") ||
    clean.includes("certified") ||
    clean.includes("course")
  ) {
    return `**Education**
• **NIAT** (NxtWave of Innovation in Advanced Technologies), Telangana, 2020–2021
• **Bachelor of Commerce**, Kannur University, Kerala, 2016–2020

**Certifications & learning**
• NIAT: IRC Certified (2021)
• Tute Dude: Master Advanced UI UX Designing (2025)
• Domestika: Digital Accessibility As A Mindset (2026)`;
  }

  // 7. Work history & engineering background
  if (
    clean.includes("experience") ||
    clean.includes("work history") ||
    clean.includes("previous") ||
    clean.includes("past work") ||
    clean.includes("career") ||
    clean.includes("software engineer") ||
    clean.includes("developer") ||
    clean.includes("metric tree") ||
    clean.includes("techwyse") ||
    clean.includes("background") ||
    clean.includes("journey")
  ) {
    return `Avinash has **5+ years** in digital product development:

• **Product Designer, Starlfinx Fintech Technology** (Chennai & Dubai), Jul 2025 – Present: end-to-end product design and UX research for a fintech ecosystem.
• **Software Engineer, Metric Tree Labs** (Kochi), May 2024 – Jan 2025: e-commerce, live-streaming and AI-powered platforms.
• **Full-Stack Developer, TechWyse IT Solutions** (Kochi), Feb 2022 – Mar 2024: CRM, sales and e-commerce web apps with Node.js, Express.js and TypeScript.

His engineering years mean he designs with technical constraints and feasibility in mind. Want to know how that shows up in his design work?`;
  }

  // 8. Collaboration with engineers & product teams
  if (
    clean.includes("collaborat") ||
    clean.includes("engineer") ||
    clean.includes("handoff") ||
    clean.includes("hand off") ||
    clean.includes("stakeholder") ||
    clean.includes("team")
  ) {
    return `Avinash worked as a **Software Engineer** and **Full-Stack Developer** before moving into design, so he speaks the engineering team's language.

• He understands **technical constraints, system workflows and feasibility** early, before designs are final.
• At Starlfinx he set up **consistent interaction patterns and reusable components**, which simplified design-to-development handoff.
• He works with product and business stakeholders to **prioritize features** around real user pain points.`;
  }

  // 9. Design systems
  if (
    clean.includes("design system") ||
    clean.includes("component") ||
    clean.includes("consistency") ||
    clean.includes("pattern library") ||
    clean.includes("tokens")
  ) {
    return `At Starlfinx, Avinash **established consistent interaction patterns and reusable design components** across several fintech products. That made the experience more consistent for users and **simplified design-to-development handoff** for engineers.

His developer background helps here: he builds components with how they'll be implemented in mind.`;
  }

  // 10. AI in design
  if (
    clean.startsWith("ai ") ||
    clean.endsWith(" ai") ||
    clean.includes(" ai ") ||
    clean.includes("artificial intelligence") ||
    clean.includes("genai") ||
    clean.includes("generative") ||
    clean.includes("claude") ||
    clean.includes("mcp") ||
    clean.includes("agentic") ||
    clean.includes("chatgpt") ||
    clean.includes("gemini")
  ) {
    return `Avinash works with **AI-native and human-in-the-loop workflows**, using tools like **Claude, MCP and agentic AI** alongside Figma and Framer.

He also has hands-on experience with **AI-powered platforms** from his engineering role at Metric Tree Labs. His approach: use AI to speed up research, exploration and validation, while keeping people in control of decisions.`;
  }

  // 11. Location / Where is Avinash based / Lives
  const isAskingLocation =
    clean.includes("where is he based") ||
    clean.includes("where does he live") ||
    clean.includes("where is he located") ||
    clean.includes("where is avinash based") ||
    clean.includes("where does avinash live") ||
    clean.includes("where is avinash") ||
    clean.includes("current location") ||
    clean === "where is he" ||
    clean === "location" ||
    clean === "where are you based" ||
    clean === "where do you live" ||
    ((clean.includes("location") || clean.includes("based in")) &&
      (clean.includes("avinash") || clean.includes("he") || clean.includes("you")));

  if (isAskingLocation) {
    return `Avinash is currently based in **Dubai, United Arab Emirates (UAE)**, working onsite on fintech ecosystems.

He also has extensive product experience in India (Chennai and Kochi), making him adept at collaborating across diverse international teams and timezones.`;
  }

  // 12. Contact
  if (
    clean.includes("contact") ||
    clean.includes("email") ||
    clean.includes("phone") ||
    clean.includes("whatsapp") ||
    clean.includes("reach") ||
    clean.includes("linkedin") ||
    clean.includes("call him") ||
    clean.includes("get in touch") ||
    clean.includes("website")
  ) {
    return `You can reach Avinash here:

• **Email:** avinashts1122@gmail.com
• **Phone:** +971 504039349
• **LinkedIn:** linkedin.com/in/avinashshajan
• **Portfolio:** www.avinashshajan.online

He's based in **Dubai, UAE**.`;
  }

  // 13. Tools
  if (
    clean.includes("tool") ||
    clean.includes("software") ||
    clean.includes("figma") ||
    clean.includes("framer") ||
    clean.includes("stack") ||
    clean.includes("technolog")
  ) {
    return `Avinash's core tools are **Figma** and **Framer**, together with **AI-native and human-in-the-loop workflows** using **Claude, MCP and agentic AI**.

From his engineering years he also knows **Node.js, Express.js, TypeScript** and database technologies, which helps him design with implementation in mind.`;
  }

  // 14. Specific Projects (FinPay, PulsePay, CardX, TrustShield, PayFlow)
  if (clean.includes("finpay")) {
    return `**FinPay** is a digital wallet and payment app designed by Avinash:

• **Overview:** Simplified everyday payment experiences covering P2P transfers, QR payments, bill payments, and biometric authentication.
• **Core Focus:** Personalized dashboards, one-tap quick actions, contextual feedback, and intelligent error recovery.
• **Measurable Impact:** Targeted a 25–35% reduction in payment-flow friction, creating a faster and more confidence-inspiring money transfer flow.`;
  }

  if (clean.includes("pulsepay")) {
    return `**PulsePay** is an enterprise payment orchestration platform designed by Avinash:

• **Overview:** Simplified complex payment infrastructure involving multi-PSP routing, smart retries, transaction monitoring, and payment analytics.
• **Core Focus:** Real-time transaction dashboards, failure management, and clear recovery states.
• **Measurable Impact:** Targeted a 15–25% improvement in payment recovery, enabling merchants to resolve failed transactions rapidly.`;
  }

  if (clean.includes("cardx")) {
    return `**CardX** is a digital card management platform designed by Avinash:

• **Overview:** Reimagined how users control virtual and physical cards, spending limits, and security locks.
• **Core Focus:** High security, user autonomy, and instant card activation.
• **Measurable Impact:** Targeted a 20–30% increase in virtual-card activation with reusable patterns for secure fintech flows.`;
  }

  if (clean.includes("trustshield") || clean.includes("fraud") || clean.includes("risk")) {
    return `**TrustShield** is an AI-powered fraud detection and risk investigation platform designed by Avinash:

• **Overview:** Turned complex risk data into intuitive alert triage, risk scoring, and suspicious transaction investigation workflows.
• **Core Focus:** Explainable AI insights, prioritized alerts, and visual decision support for risk analysts.
• **Measurable Impact:** Targeted a 30–45% reduction in fraud investigation time.`;
  }

  if (clean.includes("payflow") || clean.includes("gateway")) {
    return `**PayFlow Gateway** is a payment gateway UX designed by Avinash:

• **Overview:** Covers checkout, payment methods, 3DS authentication, refunds, settlements, and failed-payment recovery.
• **Core Focus:** Progressive disclosure, clear payment-status feedback, and accessible form design to reduce drop-offs.`;
  }

  // 15. Results & impact
  if (
    clean.includes("metric") ||
    clean.includes("impact") ||
    clean.includes("result") ||
    clean.includes("achievement") ||
    clean.includes("achieve") ||
    clean.includes("numbers") ||
    clean.includes("kpi") ||
    clean.includes("outcome") ||
    clean.includes("success")
  ) {
    return `Some measurable results from Avinash's work at Starlfinx:

• **25%** improvement in onboarding completion (registration, verification and KYC)
• **35%** reduction in task completion time (streamlined payment flows and navigation)
• **40%** fewer user errors (clearer interfaces, simpler payment flows)
• **30%** better transaction-tracking task success (clearer payment status and transaction history)

Want to hear how he approached the onboarding redesign?`;
  }

  // 16. Automotive / Car / "Where's My Car" queries
  if (
    clean.includes("car") ||
    clean.includes("vehicle") ||
    clean.includes("automotive") ||
    clean.includes("drive") ||
    clean.includes("where is my car")
  ) {
    return `While Avinash's personal vehicle details aren't part of his professional portfolio, one of his standout featured UX design projects is **"Where's My Car"**—a dedicated mobile application crafted to help users locate their parked cars with zero friction and intuitive spatial wayfinding.

As a product designer based between Dubai and India, his primary focus is on solving real-world user friction across mobile apps and complex enterprise fintech platforms like FinPay and CardX.

Would you like to explore his case study on "Where's My Car" or see his fintech design systems?`;
  }

  // 17. Design process & research
  if (
    clean.includes("process") ||
    clean.includes("methodology") ||
    clean.includes("approach") ||
    clean.includes("philosophy") ||
    clean.includes("research") ||
    clean.includes("usability") ||
    clean.includes("testing") ||
    clean.includes("validation") ||
    clean.includes("how does he design") ||
    clean.includes("problem solving") ||
    clean.includes("problem-solving")
  ) {
    return `Avinash's process is research-led and focused on simplifying complex workflows:

• **Discover:** UX research to find real user pain points and frame the problem.
• **Prioritize:** weigh feature priorities against business goals with product stakeholders.
• **Design:** user flows, information architecture, wireframes and prototypes, with clear UX writing.
• **Validate:** usability testing before and after release. At Starlfinx this cut task completion time by **35%**.
• **Hand off:** reusable components and consistent patterns so engineers can build it accurately.`;
  }

  // 18. Mentorship, 1:1 Sessions & Consultation
  if (
    clean.includes("mentor") ||
    clean.includes("session") ||
    clean.includes("book") ||
    clean.includes("advice") ||
    clean.includes("guidance") ||
    clean.includes("consult")
  ) {
    return `Avinash actively offers 1:1 mentorship and consultation sessions for designers and product teams:

• **Portfolio Reviews & Feedback:** Deep dive into case studies, storytelling, and hiring positioning.
• **Product Strategy & Design Systems:** Structuring scalable design systems and token architecture.
• **Career Growth & Interview Prep:** Guidance for growing into product design roles and navigating cross-functional team dynamics.

You can book a session directly through the **Book a Session** tab on his portfolio or reach out via email at avinashts1122@gmail.com!`;
  }

  // 19. Hobbies, Interests & Life Outside Work
  if (
    clean.includes("hobby") ||
    clean.includes("hobbies") ||
    clean.includes("free time") ||
    clean.includes("outside work") ||
    clean.includes("interest") ||
    clean.includes("personal")
  ) {
    return `Outside of shipping enterprise products, Avinash is deeply interested in:

• **Creative Coding & 3D Spatial UI:** Experimenting with motion interactions, Three.js, and browser-based creative coding.
• **AI Workflows & Next-Gen Interfaces:** Testing generative AI tools, prompt engineering, and conversational design paradigms.
• **Community Mentorship:** Running active discussions on design systems, typography, and UX best practices in his WhatsApp design community.`;
  }

  // 23. Anything else. Without a live AI connection we can't answer general-knowledge questions,
  // so say so honestly and bridge to Avinash in the same friendly style the AI uses.
  const bridges = [
    "Great question! I can't look that one up right now, but here's something I do know: Avinash has spent 5+ years building digital products, and at Starlfinx he improved onboarding completion by **25%**. Want to hear how he did it?",
    "Ooh, interesting one! That's outside what I can answer at the moment, but I can tell you Avinash went from full-stack developer to product designer, which is why engineers love his handoffs. Curious about his design process?",
    "Fun question! I can't fetch that right now, but speaking of impressive things: Avinash's clearer payment flows at Starlfinx cut user errors by **40%**. Want the story behind it?",
  ];
  return bridges[clean.length % bridges.length];
}