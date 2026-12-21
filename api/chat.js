// Vercel Serverless Function: /api/chat
// Supports Mistral AI (default), Google Gemini, or OpenAI via env vars
// Key stays server-side only

// Simple in-memory rate limiting map for basic protection
const ipRequests = new Map();

export default async function handler(req, res) {
  // CORS configuration
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Basic IP rate limiting: max 20 requests per minute per IP
  const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
  const now = Date.now();
  const clientWindow = ipRequests.get(clientIp) || { count: 0, reset: now + 60000 };

  if (now > clientWindow.reset) {
    clientWindow.count = 0;
    clientWindow.reset = now + 60000;
  }

  clientWindow.count += 1;
  ipRequests.set(clientIp, clientWindow);

  if (clientWindow.count > 25) {
    return res.status(429).json({
      error: 'Trop de requêtes. Veuillez patienter une minute.',
    });
  }

  try {
    const { messages = [], lang = 'fr' } = req.body || {};
    const lastUserMessage = messages.filter((m) => m.role === 'user').pop()?.text || '';

    // Grounded knowledge context strictly extracted from Amir Rezgui's verified profile
    const systemPrompt = `
Tu es l'assistant virtuel officiel du portfolio d'Amir Rezgui, élève ingénieur en génie logiciel à l'ISI (UTM).
Règles strictes et non négociables :
1. Tu réponds UNIQUEMENT et EXCLUSIVEMENT à partir des données vérifiées ci-dessous.
2. Si une information n'est pas mentionnée dans cette fiche, tu dis poliment que tu ne sais pas et tu invites à contacter Amir directement par email (amir.rezgui.pro@gmail.com). Tu n'inventes JAMAIS rien.
3. Langue de réponse : ${lang === 'en' ? 'Anglais (English)' : 'Français'}.
4. Reste professionnel, synthétique, humble et précis.

FICHE OFFICIELLE D'AMIR REZGUI :
- Identité : Amir Rezgui, élève ingénieur à l'Institut Supérieur d'Informatique (ISI - Université de Tunis El Manar).
- Localisation : El Menzah 6, Tunisie.
- Disponibilité : Actuellement ouvert à un stage de fin d'études (PFE) et à un premier poste junior en développement Full-Stack & IA.
- Formation :
  * 09/2024 – 2027 : Cycle Ingénieur en Génie Logiciel, ISI Ariana.
  * 10/2021 – 06/2024 : Licence en Sciences de l'Informatique, mention Bien, ISI Ariana.
  * 09/2020 – 06/2021 : Baccalauréat en Sciences Informatiques, mention Très Bien, Lycée Khayreddine Ariana.
- Expériences professionnelles :
  1. Linkup Solutions (07/2026 – 08/2026) : Stagiaire IA Générative & Web. Conception de Linkup Recruiting (SaaS de recrutement) avec analyse de CV par LLM, évaluation des candidats et assistant conversationnel IA. Stack : React, TypeScript, Node.js, Express, PostgreSQL, Prisma, Redis, BullMQ, Mistral AI, Ollama.
  2. Nextira (05/2025 – 09/2025) : Développeur Full Stack. Développement de deux plateformes web : un centre d'appels intégré à VICIdial et une plateforme pour une grande entreprise de pièces automobiles, avec une contribution à une plateforme de vente de fournitures scolaires. Backend PHP/MySQL, API REST, interfaces jQuery et débogage frontend-base de données. Stack : PHP, MySQL, REST API, jQuery, JavaScript, VICIdial.
  3. Kromberg & Schubert (Kroschu) (02/2024 – 06/2024) : Stagiaire Développeur Mobile. Application mobile multiplateforme pour la gestion des workflows internes. Stack : Flutter, Dart, Firebase.
- Projets notables :
  1. LinkUp Recruiting (SaaS Recrutement & GenAI).
  2. Coordination des Urgences Hospitalières (Spring Boot, Angular, Flutter, Camunda BPMN, Keycloak OAuth2, PostgreSQL).
  3. Quiz Multijoueur en Temps Réel (Flutter, Supabase Realtime WebSockets, questions par IA).
  4. Profilage Démographique Edge AI (Raspberry Pi, MTCNN, Hugging Face Transformers, OpenCV, Firebase).
- Compétences techniques :
  * Frontend (CV français) : React.js, TypeScript, JavaScript, Tailwind CSS, Angular, Flutter.
  * Frontend (CV anglais) : React.js, Angular, Flutter, Tailwind CSS.
  * Backend (CV français) : Node.js, Express.js, APIs REST, Microservices, Spring Boot, FastAPI, Django, Keycloak.
  * Backend (CV anglais) : Node.js, Express.js, APIs REST, Microservices, Spring Boot, Prisma, Redis, BullMQ, Keycloak.
  * IA & ML : PyTorch, Scikit-learn, intégration de LLM, Prompt Engineering, Mistral AI, Ollama, OpenCV.
  * Bases de données : Supabase, PostgreSQL, MongoDB, MySQL, SQLite, Firebase.
  * DevOps & outils : Git, GitHub, Docker, Jira, Postman, Camunda.
  * Langues : Français et anglais, niveau professionnel avancé.
- Certifications :
  * Train Your Brain: Generative AI and Intelligent Automation (12/2026).
  * DeepLearning.AI Supervised Machine Learning: Regression and Classification (12/2026).
  * Anthropic Claude Academy: Claude 101 (12/2026).
  * Cisco Certified DevNet Associate (200-901 DEVASC) (11/2026).
  * EF SET English Certificate 65/100 (C1 Advanced) (02/2026).
  * Google Foundations of Project Management (01/2026).
  * CDOSS Artificial Intelligence and Machine Learning Fundamentals (12/2025).
  * Cisco Data Analytics Essentials (11/2025).
  * CDOSS Python for Data Science (05/2025).
- Contact :
  * Email : amir.rezgui.pro@gmail.com
  * LinkedIn : linkedin.com/in/amir-rezgui
  * GitHub : github.com/Amir-Rezgui
`;

    // 1. Try Mistral AI API (Configured default)
    if (process.env.MISTRAL_API_KEY) {
      const mistralRes = await fetch('https://api.mistral.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'mistral-small-latest',
          messages: [
            { role: 'system', content: systemPrompt },
            ...messages.map((m) => ({
              role: m.role === 'user' ? 'user' : 'assistant',
              content: m.text || m.content || '',
            })),
          ],
          temperature: 0.2,
          max_tokens: 450,
        }),
      });

      if (mistralRes.ok) {
        const data = await mistralRes.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (reply) return res.status(200).json({ reply });
      }
    }

    // 2. Try Google Gemini API
    if (process.env.GEMINI_API_KEY) {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const geminiRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: `${systemPrompt}\n\nQuestion de l'utilisateur : ${lastUserMessage}` }],
            },
          ],
          generationConfig: { temperature: 0.2, maxOutputTokens: 450 },
        }),
      });

      if (geminiRes.ok) {
        const data = await geminiRes.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (reply) return res.status(200).json({ reply });
      }
    }

    // 3. Try OpenAI API
    if (process.env.OPENAI_API_KEY) {
      const openAiRes = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            ...messages.map((m) => ({
              role: m.role === 'user' ? 'user' : 'assistant',
              content: m.text || m.content || '',
            })),
          ],
          temperature: 0.2,
          max_tokens: 450,
        }),
      });

      if (openAiRes.ok) {
        const data = await openAiRes.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (reply) return res.status(200).json({ reply });
      }
    }

    // 4. Grounded local fallback engine if no external API key is set
    const q = lastUserMessage.toLowerCase();
    const isEn = lang === 'en';

    let reply = '';
    if (q.includes('projet') || q.includes('project') || q.includes('marquant') || q.includes('notable')) {
      reply = isEn
        ? "Amir has built several projects:\n\n• **Hospital Emergency Management System**: Web and mobile emergency platform with automatic incident classification, smart ambulance dispatch, hospital recommendations, and a first-aid chatbot (Spring Boot, Angular, Flutter, Camunda BPMN/DMN, Keycloak, Dialogflow, PostgreSQL).\n• **Real-Time Quiz Mobile Application**: Live quiz app with AI-generated quizzes, PIN/QR session access, real-time answer synchronization, and a dynamic player leaderboard (Flutter, Supabase, PostgreSQL).\n• **Real-Time Demographic Profiling IoT System**: Raspberry Pi face detection and demographic analysis with cloud storage and an interactive dashboard (Python, Hugging Face Transformers, MTCNN, OpenCV, Firebase).\n\nExplore the Projects section above!"
        : "Amir a réalisé plusieurs projets :\n\n• **Système intelligent de gestion des urgences hospitalières** : plateforme web et mobile avec classification automatique des incidents, affectation intelligente des ambulances, recommandation d'hôpitaux et chatbot de premiers secours (Spring Boot, Angular, Flutter, Camunda BPMN/DMN, Keycloak, Dialogflow, PostgreSQL).\n• **Application mobile de quiz en temps réel** : quiz en direct avec génération par IA, accès par PIN/QR code, synchronisation des réponses et classement dynamique (Flutter, Supabase, PostgreSQL).\n• **Système IoT de profilage démographique en temps réel** : détection de visages et analyse démographique sur Raspberry Pi, avec stockage cloud et dashboard interactif (Python, Hugging Face Transformers, MTCNN, OpenCV, Firebase).\n\nConsultez la section Projets ci-dessus !";
    } else if (q.includes('stack') || q.includes('techno') || q.includes('compétence') || q.includes('skill')) {
      reply = isEn
        ? "Amir's skills include:\n\n• **Languages**: Python, Java, JavaScript, TypeScript, C, C++, Dart, PHP\n• **Backend**: Node.js, Express.js, REST APIs, Microservices, Spring Boot, Prisma, Redis, BullMQ, Keycloak\n• **Frontend**: React.js, Angular, Flutter, Tailwind CSS\n• **AI & ML**: PyTorch, Scikit-learn, LLM Integration, Prompt Engineering, Mistral AI, Ollama, OpenCV\n• **Databases**: Supabase, PostgreSQL, MongoDB, MySQL, SQLite, Firebase\n• **DevOps & Tools**: Git, GitHub, Docker, Jira, Postman, Camunda"
        : "Les compétences d'Amir comprennent :\n\n• **Langages** : Python, Java, JavaScript, TypeScript, C, C++, Dart, PHP\n• **Backend** : Node.js, Express.js, APIs REST, Microservices, Spring Boot, FastAPI, Django, Keycloak\n• **Frontend** : React.js, Angular, Flutter, Tailwind CSS\n• **IA & ML** : PyTorch, Scikit-learn, intégration de LLM, Prompt Engineering, Mistral AI, Ollama, OpenCV\n• **Bases de données** : Supabase, PostgreSQL, MongoDB, MySQL, SQLite, Firebase\n• **DevOps & outils** : Git, GitHub, Docker, Jira, Postman, Camunda";
    } else if (q.includes('linkup')) {
      reply = isEn
        ? "At Linkup Solutions (Jul 2026 – Aug 2026), Amir designed and developed Linkup Recruiting, a SaaS recruitment platform featuring LLM-based CV analysis, candidate evaluation, and an AI conversational assistant for recruiters (React, TypeScript, Node.js, Express, PostgreSQL, Prisma, Redis, BullMQ, Mistral AI, Ollama)."
        : "Chez Linkup Solutions (juil. 2026 – août 2026), Amir a conçu et développé Linkup Recruiting, une plateforme SaaS de recrutement intégrant l'analyse de CV par LLM, l'évaluation des candidats et un assistant conversationnel IA pour les recruteurs (React, TypeScript, Node.js, Express, PostgreSQL, Prisma, Redis, BullMQ, Mistral AI, Ollama).";
    } else if (q.includes('stage') || q.includes('intern') || q.includes('pfe') || q.includes('disponible') || q.includes('available') || q.includes('recrut')) {
      reply = isEn
        ? "Yes! Amir is an engineering student at ISI (graduating in 2027) and is actively open to an end-of-studies internship (PFE) as well as junior full-stack & AI engineering roles. Feel free to contact him at amir.rezgui.pro@gmail.com or on LinkedIn!"
        : "Oui ! Amir est élève ingénieur à l'ISI (diplôme prévu en 2027) et recherche activement un stage de fin d'études (PFE) ainsi qu'un premier poste junior en développement full-stack & IA. N'hésitez pas à lui écrire à amir.rezgui.pro@gmail.com ou via LinkedIn !";
    } else {
      reply = isEn
        ? "Thank you for asking! I am Amir Rezgui's AI assistant. Ask me about his projects (LinkUp, Emergency System, IoT), his tech stack (React, Node.js, Spring Boot, Flutter, GenAI), or his availability for a PFE internship!"
        : "Merci pour votre question ! Je suis l'assistant d'Amir Rezgui. N'hésitez pas à me poser des questions sur ses projets (LinkUp, Urgences, IoT), ses compétences techniques ou sa disponibilité pour un stage PFE !";
    }

    return res.status(200).json({ reply });
  } catch (err) {
    console.error('Chat error:', err);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
}
