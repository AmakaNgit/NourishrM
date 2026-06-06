module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const groqKey     = process.env.GROQ_API_KEY;
  const unsplashKey = process.env.UNSPLASH_ACCESS_KEY;

  if (!groqKey) return res.status(500).json({ error: 'GROQ_API_KEY not configured' });

  try {
    const { prompt } = req.body;

    // ── STEP 1: Generate meal plan with Groq ──
    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + groqKey
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 2048
      })
    });

    if (!groqRes.ok) {
      const err = await groqRes.text();
      console.error('Groq error:', groqRes.status, err);
      return res.status(502).json({ error: 'Groq API error: ' + groqRes.status });
    }

    const groqData = await groqRes.json();
    const rawText  = groqData.choices?.[0]?.message?.content || '';

    // ── STEP 2: Parse JSON ──
    let plan;
    try {
      const cleaned   = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
      const jsonStart = cleaned.indexOf('{');
      const jsonEnd   = cleaned.lastIndexOf('}') + 1;
      plan = JSON.parse(cleaned.slice(jsonStart, jsonEnd));
    } catch (e) {
      console.error('JSON parse failed:', rawText.slice(0, 300));
      return res.status(422).json({ error: 'Could not parse meal plan' });
    }

    // ── STEP 3: Fetch food images from Unsplash (free, direct HTTPS URLs) ──
    if (unsplashKey && plan.meals) {
      const fetchImage = async (mealName) => {
        try {
          const query = encodeURIComponent(
            mealName.split(/[&,+]/)[0].trim() + ' food dish'
          );
          const r = await fetch(
            `https://api.unsplash.com/photos/random?query=${query}&orientation=landscape&content_filter=high`,
            { headers: { Authorization: 'Client-ID ' + unsplashKey } }
          );
          if (r.ok) {
            const d = await r.json();
            return d.urls?.regular || null;
          }
        } catch (e) {}
        return null;
      };

      const imgs = await Promise.all([
        ...plan.meals.map(m => fetchImage(m.name)),
        fetchImage(plan.featured_meal?.name || 'food')
      ]);

      plan.meals.forEach((m, i) => { m.image = imgs[i]; });
      if (plan.featured_meal) plan.featured_meal.image = imgs[plan.meals.length];
    }

    return res.status(200).json({ text: JSON.stringify(plan) });

  } catch (err) {
    console.error('Function error:', err.message);
    return res.status(500).json({ error: err.message });
  }
};
