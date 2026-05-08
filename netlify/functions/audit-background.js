// Netlify Background Function — apparel brand audit
// Has up to 15 minutes runtime.

import { getStore } from "@netlify/blobs";

function buildPrompt(f) {
  return `You are a senior apparel brand strategist with 20+ years across technical outdoor (Arc'teryx, Patagonia), athleisure (Lululemon, Nike), and premium contemporary (Aimé Leon Dore, Stüssy). You run rigorous, no-fluff brand audits using apparel-specific primitives — not CPG frameworks.

The category determines which primitives matter most. Adapt your analysis accordingly:
- Technical outdoor: tier ladder discipline, technical claims (Gore-Tex, PFC-free), repair programs, sustainability ledger, durability messaging
- Athleisure: fabric platforms, fit innovation, community/brand world, drop cadence
- Premium contemporary: drop cadence, collab strategy, cultural capital, retailer pickup signals
- Luxury: quiet luxury vs. logo-forward, materials provenance, distribution discipline
- Mass/value: speed-to-market, breadth of assortment, price laddering
- Heritage/Americana: archive leverage, reissue strategy, brand-world consistency

INPUT:
Brand: ${f.product_name || 'N/A'} | Category: ${f.category || ''} - ${f.subcategory || ''}
Tier Position: ${f.tier_position || ''} | Price Architecture: ${f.price_architecture || ''}
Target Consumer: ${f.target_consumer || 'N/A'}
Brand Promise: ${f.brand_promise || 'N/A'}
Technical Claims / Materials: ${f.technical_claims || ''}
Drop / Collection Cadence: ${f.drop_cadence || ''}
Genuine Differentiation: ${f.differentiation || ''}

COMPETITIVE SET:
1. ${f.c1_name || ''} (${f.c1_pos || ''}): ${f.c1_threat || ''}
2. ${f.c2_name || ''} (${f.c2_pos || ''}): ${f.c2_threat || ''}
3. ${f.c3_name || ''} (${f.c3_pos || ''}): ${f.c3_threat || ''}
Category Context: ${f.comp_context || ''}

DISTRIBUTION & RETAIL:
Geography: ${f.geography || ''} | Distribution Stage: ${f.dist_stage || ''}
Retail Channels: ${f.channels || ''} | Current Footprint: ${f.footprint || ''}
DTC vs. Wholesale Mix: ${f.distribution_mix || ''}

STAGE & CONSTRAINTS:
Brand Stage: ${f.brand_stage || ''} | Team: ${f.team_size || ''}
Funding: ${f.funding || ''} | Marketing Budget: ${f.mktg_budget || ''}
Production Model: ${f.production_model || ''}
Marketing Channels: ${f.mktg_channels || ''}

FINANCIAL & SUSTAINABILITY:
Markdown Discipline: ${f.markdown_discipline || ''}
Target Gross Margin: ${f.gross_margin || ''}
Sustainability Position: ${f.sustainability || ''}
Certifications: ${f.certs || ''}

Be ruthlessly specific. Name specific competitors, retailers, fabrics, certifications. Calibrate to actual stage and constraints. Use apparel vocabulary — markdown discipline, tier laddering, drop cadence, wholesale wall presence, resale signals, MSRP integrity. Return ONLY valid JSON, no markdown:
{
  "verdict": {"signal":"green|yellow|red","headline":"sharp 8-10 word headline","summary":"3-5 sentences with priorities"},
  "competitive": {
    "overview":"2-3 paragraphs naming competitors and category dynamics with apparel-specific lens",
    "market_dynamics":"1 paragraph on category forces — markdown discipline pressure, retailer consolidation, sustainability shifts, drop-model adoption, etc.",
    "competitors":[{"name":"","positioning":"","strengths":["",""],"weaknesses":["",""],"threat_level":"high|medium|low","opportunity_gap":""}],
    "white_space":"specific underserved positioning territory in this apparel segment",
    "differentiation_score":65,
    "differentiation_rationale":"2-3 sentences on the score using apparel primitives",
    "vulnerabilities":["","",""],
    "advantages":["","",""],
    "competitive_moat":"what makes this brand defensible long-term — fabric IP, retail relationships, archive depth, community, sustainability program, price floor discipline, etc."
  },
  "distribution": {"priority":"critical|watch|strong","headline":"","insights":"DTC vs wholesale strategy, retail wall presence, store density, MSRP integrity, key retailer relationships","actions":["","",""]},
  "marketing": {"priority":"","headline":"","insights":"brand world, drop cadence, founder-led storytelling, cultural capital, community building","actions":["","",""]},
  "financial": {"priority":"","headline":"","insights":"markdown discipline, full-price sell-through, outlet strategy, gross margin protection, inventory risk","actions":["","",""]},
  "legal": {"priority":"","headline":"","insights":"sustainability claim substantiation, supply chain transparency requirements, IP protection on technical innovations","actions":["","",""]},
  "innovation": {"priority":"","headline":"","insights":"collection architecture (core vs seasonal split, carryover %), tier laddering discipline, technical platform development, collab strategy","actions":["","",""]}
}`;
}

export default async (req) => {
  console.log('[bg] audit-background invoked');
  const store = getStore('audits');
  let jobId;

  try {
    const body = await req.json();
    jobId = body.jobId;
    console.log('[bg] jobId received:', jobId);

    if (!jobId) {
      return new Response('Missing jobId', { status: 400 });
    }

    const job = await store.get(jobId, { type: 'json' });
    if (!job || !job.formData) {
      console.log('[bg] no job record found for', jobId);
      await store.setJSON(jobId, { status: 'error', error: 'Job not found' });
      return new Response('Job not found', { status: 404 });
    }

    const formData = job.formData;
    console.log('[bg] starting audit for brand:', formData.product_name);

    await store.setJSON(jobId, { status: 'processing', formData, createdAt: Date.now() });

    const apiKey = Netlify.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) {
      await store.setJSON(jobId, { status: 'error', error: 'Server misconfiguration' });
      return new Response('No API key', { status: 500 });
    }

    const prompt = buildPrompt(formData);
    console.log('[bg] calling Anthropic...');

    const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 8000,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    console.log('[bg] Anthropic responded with status:', apiRes.status);

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      await store.setJSON(jobId, { status: 'error', error: 'Anthropic API error', detail: errText.slice(0, 500) });
      return new Response('API error', { status: 502 });
    }

    const data = await apiRes.json();
    let text = data.content[0].text.trim();
    text = text.replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/\s*```$/, '').trim();

    const audit = JSON.parse(text);

    await store.setJSON(jobId, {
      status: 'complete',
      audit,
      completedAt: Date.now()
    });

    console.log('[bg] DONE — saved result for', jobId);
    return new Response('OK', { status: 200 });

  } catch (err) {
    console.log('[bg] caught error:', err.message);
    if (jobId) {
      await store.setJSON(jobId, {
        status: 'error',
        error: err.message || 'Unknown error',
        completedAt: Date.now()
      });
    }
    return new Response('Error', { status: 500 });
  }
};
