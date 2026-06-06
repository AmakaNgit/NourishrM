module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return res.status(500).json({ error: 'GROQ_API_KEY not configured' });

  try {
    const { prompt } = req.body;

    // ── STEP 1: Call Groq ──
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
      const errText = await groqRes.text();
      console.error('Groq error:', groqRes.status, errText);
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
      return res.status(422).json({ error: 'Could not parse meal plan', raw: rawText.slice(0, 200) });
    }

    // ── STEP 3: Generate food image URLs (loremflickr — free, no key needed) ──
    // Produces consistent, relevant food photos for any meal name
    const getMealImageUrl = (mealName) => {
      const keyword = mealName
        .split(/[&,+]/)[0]
        .replace(/\b(grilled|fried|boiled|steamed|baked|smoked|spicy|crispy|with|and|in|on|of)\b/gi, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '') || 'food';

      // Hash meal name for consistent image (same meal = same photo every time)
      const lock = mealName.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 2000;
      return `https://loremflickr.com/500/400/${keyword},food/all?lock=${lock}`;
    };

    if (plan.meals) {
      plan.meals.forEach(meal => { meal.image = getMealImageUrl(meal.name); });
    }
    if (plan.featured_meal) {
      plan.featured_meal.image = getMealImageUrl(plan.featured_meal.name);
    }

    return res.status(200).json({ text: JSON.stringify(plan) });

  } catch (err) {
    console.error('Function error:', err.message);
    return res.status(500).json({ error: err.message });
  }
};
