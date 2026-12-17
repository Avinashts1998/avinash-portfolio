// ============================================================================
// PREDEFINED AI QUESTIONS & APPROVED ANSWERS
// This is the one place to edit them. Each question appears in the Ask AI banner,
// and its answer is given to the AI as the approved facts for that question.
// The AI also uses every answer here as knowledge for related questions.
// Keep answers factual: the AI rewords them in its own friendly voice.
// ============================================================================

export interface PortfolioQAItem {
  id: number;
  question: string;
  answer: string;
}

export const portfolioQA: PortfolioQAItem[] = [
  {
    id: 1,
    question: "Why should we hire him for a Product Designer role?",
    answer: `Avinash stands out for several reasons that make him a strong candidate for a Product Designer role:

• **Proven Track Record:** He has worked on StarPay, a mobile payment application, contributing to the design of key financial experiences, including digital payments, wallet management, card services, transaction management, user onboarding, and KYC (Know Your Customer) processes.
• **End-to-End Design Ownership:** He approaches product design beyond just creating interfaces, working across problem understanding, user flows, interaction design, wireframing, prototyping, and UI design to build meaningful user experiences.
• **Complex Problem Solving:** His experience designing fintech products has helped him understand complex financial workflows and translate them into intuitive, accessible, and user-friendly experiences.
• **Systems Thinking:** He considers the bigger picture when designing, ensuring consistency across features, simplifying complex interactions, and building scalable design solutions that support both business objectives and user needs.

Avinash combines a strong technical foundation with product thinking, design execution, and a user-centered approach. His ability to connect business requirements with practical user experiences makes him a valuable addition to a product design team.`,
  },
  {
    id: 2,
    question: "What kind of designer is he and what are his core strengths?",
    answer: `Avinash is a Product Designer who combines a user-centered mindset with a strong technical foundation, product thinking, and end-to-end design ownership. He focuses on solving real user problems, simplifying complex workflows, and creating scalable digital experiences that balance user needs with business objectives.

His core strengths:

• **End-to-End Product Ownership:** He navigates the entire design process, from initial discovery and problem framing to interaction design, prototyping, validation, and final delivery, ensuring alignment and accountability at every stage.
• **Systems Thinking:** He focuses on complete workflows and interconnected experiences rather than individual screens, crafting solutions that work seamlessly across complex products and ecosystems.
• **Simplifying Complex Workflows:** He specializes in making complicated fintech and enterprise workflows intuitive, accessible, and easy to navigate.
• **Research & Validation:** He uses UX research, usability testing, and design validation to uncover real user pain points, challenge assumptions, and ensure solutions address actual needs.
• **AI Integration:** He explores AI as a practical tool for improving user experiences and accelerating workflows, focusing on meaningful integration rather than treating AI as just another feature.
• **Cross-Functional Collaboration:** He works closely with product managers, engineers, business teams, and stakeholders to surface trade-offs early, align priorities, and establish shared ownership of product decisions.
• **Data-Informed Design:** He considers measurable outcomes such as task completion rates, time on task, and error rates to evaluate design effectiveness and guide improvements.

His skills include:

• **Product & Strategy:** Product strategy, product thinking, problem framing, product discovery, enterprise SaaS, and feature prioritisation.
• **Design Craft:** UX research, interaction design, information architecture, user flows, wireframing, prototyping, design systems, usability testing, UX writing, and design validation.
• **Tools & AI:** Figma, Framer, Claude, MCP, and agentic AI workflows, with an AI-native and human-in-the-loop approach.`,
  },
  {
    id: 3,
    question: "Can you summarize his experience at Starlfinx Fintech and key contributions?",
    answer: `At Starlfinx, Avinash works as a Product Designer, contributing to the design and development of a mobile payment application and its broader payment ecosystem since July 2025. His work focuses on simplifying complex financial experiences, improving usability, and creating seamless digital payment journeys. Here's an overview of his experience and key contributions:

• **Mobile Payment Application — End-to-End Product Design:** Contributed to designing a comprehensive mobile payment experience, covering payment processing, card management, KYC, and user onboarding. Worked across interconnected financial services to create consistent and intuitive user journeys.
• **User Onboarding & KYC:** Owned the end-to-end onboarding UX, including registration, identity verification, and KYC processes. Simplified workflows and document submission, improving onboarding completion by 25%.
• **Payment Experience Optimisation:** Streamlined payment flows and simplified navigation through usability testing, reducing task completion time by 35%.
• **Error Reduction & Usability Improvements:** Minimized user errors by 40% through clearer interfaces, simplified interactions, and improved payment workflows.
• **Transaction Tracking:** Improved transaction tracking task success by 30% through clearer payment status indicators, structured transaction histories, and better transaction visibility.
• **Cross-Functional Collaboration:** Participated in product discovery, requirement discussions, design reviews, and implementation feedback. Collaborated with developers and other designers while balancing design decisions with technical feasibility.

**Design Process & Tools:** His work involves Figma, wireframing, prototyping, information architecture, user flows, usability testing, design systems, component libraries, developer handoff, and AI-assisted research and ideation.

Avinash's experience at Starlfinx demonstrates his ability to navigate complex fintech workflows, take ownership of end-to-end design experiences, and translate challenging financial requirements into intuitive, user-centered solutions.`,
  },
  {
    id: 4,
    question: "Show me his most impactful projects and what he achieved.",
    answer: `**His most impactful work is at Starlfinx Fintech Technology**, where he designs across a multi-product fintech ecosystem (payments, wallets, cards and financial services). Verified results:

• **Onboarding (registration, verification, KYC):** **25% improvement in onboarding completion**
• **Payment flows:** **35% reduction in task completion time**
• **Interface clarity:** **40% fewer user errors**
• **Transaction tracking:** **30% better task success**

His featured case studies, which you can explore on the **Works** page:

• **FinPay – Digital Wallet & Payment App:** P2P transfers, QR payments, bill payments, transaction history and biometric authentication, designed to reduce payment-flow friction.
• **PulsePay – Payment Orchestration Platform:** multi-PSP routing, smart retries, transaction monitoring and failure management, simplified into clear dashboards and actionable error states.
• **CardX – Digital Card Management Platform:** virtual and physical cards, spending limits, freeze/unfreeze and card controls, focused on security and user control.
• **TrustShield – Fraud Detection & Risk Platform:** fraud alerts, risk scoring and investigation workflows with explainable, AI-powered insights.

Across all of them, the pattern is the same: **turning complicated financial workflows into simple, clear experiences, and measuring the result.**`,
  },
  {
    id: 5,
    question: "How does he approach problem-solving and product thinking?",
    answer: `**Avinash approaches problems in a structured, research-led and outcome-driven way**, balancing user needs, business goals and technical feasibility.

• **Problem framing:** he breaks unclear, complex challenges into well-defined problems, with clear scope, constraints and trade-offs.
• **Systems thinking:** he looks at the entire user journey, including workflows, dependencies and edge cases, not just individual screens.
• **Research first:** he identifies real user pain points through UX research before designing solutions.
• **Validation:** he tests designs with users and measures outcomes like completion rates, task time and errors.
• **Product-minded prioritization:** he evaluates feature priorities and aligns product decisions with business goals, focusing on what creates the most value.
• **Early collaboration:** he involves product and engineering early, so technical and business constraints surface before designs are final.

At Starlfinx this approach led to:
• **25% improvement in onboarding completion**
• **35% reduction in task completion time**
• **40% fewer user errors**
• **30% better transaction-tracking task success**

His product thinking moves the question from "How should we design this?" to **"Why are we building this, who is it for, what outcome should it create, and how do we know it worked?"**`,
  },
  {
    id: 6,
    question: "What is his experience with AI in design workflows and products?",
    answer: `**Avinash works with AI both in how he designs and in the products he has helped build.**

• **AI-native workflows:** he uses **AI-native and human-in-the-loop workflows**, with **Claude, MCP and agentic AI** alongside **Figma** and **Framer**, to speed up research, exploration, prototyping and iteration.
• **Human in the loop:** AI accelerates the work, but people stay in control of decisions.
• **AI-powered products:** as a Software Engineer at **Metric Tree Labs**, he contributed to **AI-powered platforms**, alongside e-commerce and live-streaming products.
• **AI in fintech design:** his **TrustShield** case study explores fraud detection with AI-powered insights and explainable risk information, so teams can trust and act on what the AI shows.
• **Technical understanding:** his engineering background helps him think through data, system behavior, edge cases and how AI features can realistically fit into existing workflows.

He sees AI not as a trend or a UI add-on, but as a **capability that can change how users get tasks done**.`,
  },
  {
    id: 7,
    question: "How does he collaborate with engineers and product teams?",
    answer: `**Cross-functional collaboration is one of Avinash's strongest areas**, largely because he has worked on both sides.

Before moving into design, he spent years as a **Full-Stack Developer** (TechWyse IT Solutions) and **Software Engineer** (Metric Tree Labs), building CRM, e-commerce, live-streaming and AI-powered platforms with **Node.js, Express.js and TypeScript**. He knows technical constraints, system workflows and implementation feasibility first-hand.

His typical approach:

**Product** → understand requirements and business goals
↓
**UX** → understand users and define the experience
↓
**Design** → explore and validate solutions
↓
**Engineering** → check technical feasibility early
↓
**Design + Engineering** → refine the solution together
↓
**Development** → handoff and implementation
↓
**Validation** → confirm the product matches the intended experience

At **Starlfinx**, he established **consistent interaction patterns and reusable design components** across fintech products, which **simplified design-to-development handoff**. He also works with product and business stakeholders to evaluate feature priorities and align decisions with business goals.

He sees **engineers as design partners**, not people who receive designs at the end, which leads to better feasibility, faster iteration and higher implementation quality.`,
  },
];
