// Short knowledge-base text for DEMO MODE only (from track-health/rag/kb/*.md, marked REVIEW there).
// In live mode the backend's RAG + Qwen text is shown instead.
export const DEMO_KB: Record<string, { cause: string; solution: string }> = {
  rail_crack: {
    cause: 'Impulsive vibration (kurtosis above 4 or crest factor above 6) at one fixed position usually means a transverse or vertical crack in the rail head or web, a broken weld, or a cracked fishplate.',
    solution: 'Impose a speed restriction at once. Clamp the rail with joggled fishplates as an emergency repair, then cut out the cracked length and weld in a closure rail.',
  },
  rail_wear: {
    cause: 'Raised vibration without sharp impacts points to gradual wear: head wear on curves, corrugation, battered rail ends or poor packing.',
    solution: 'Grind the rail to restore the profile, renew fastenings and pads, and plan rail renewal if the head wear is past the limit.',
  },
  misalignment: {
    cause: 'High lateral acceleration means the track is out of line or gauge: lateral shift after heat, weak ballast shoulders or loose fastenings.',
    solution: 'Re-align and re-gauge the track, tighten fastenings and restore the ballast shoulder.',
  },
  thermal_expansion: {
    cause: 'The rail is hotter than its neutral temperature, so it tries to expand; in welded rail compressive stress builds up (about 2.3 MPa per degree C).',
    solution: 'Apply a heat speed restriction in hot hours, keep the ballast shoulder full and de-stress the rail if the neutral temperature is too low.',
  },
  thermal_contraction: {
    cause: 'The rail is colder than its neutral temperature and is pulled into tension, which opens cracks and can fracture welds.',
    solution: 'Check welds and joints with USFD, tighten joint bolts and repair any fractured weld.',
  },
  buckling_risk: {
    cause: 'Compressive thermal stress is close to the limit the track can hold; the rail can jump sideways into a sun kink.',
    solution: 'Apply a heat speed restriction or stop traffic if a kink is seen, restore the ballast shoulder and de-stress the rail.',
  },
  load_change: {
    cause: 'Combined stress is higher than normal: a heavier axle load, a wheel flat, or a support problem such as a hanging sleeper.',
    solution: 'Check the axle load and rolling stock, pack hanging sleepers and replace damaged pads.',
  },
  track_distortion: {
    cause: 'Total stress is above the safe limit; rail, sleepers or formation may be deforming.',
    solution: 'Restrict or stop traffic, then lift, pack and tamp the track and replace broken sleepers.',
  },
}

export const FAULT_HI: Record<string, string> = {
  rail_crack: 'रेल में दरार', rail_wear: 'रेल का घिसाव', misalignment: 'ट्रैक का संरेखण बिगड़ा',
  thermal_expansion: 'गर्मी से रेल का फैलाव', thermal_contraction: 'ठंड से रेल का सिकुड़ना',
  buckling_risk: 'रेल के मुड़ने (बकलिंग) का खतरा', load_change: 'भार में बदलाव', track_distortion: 'ट्रैक में विकृति',
}
export const FIX_HI: Record<string, string> = {
  rail_crack: 'तुरंत गति प्रतिबंध लगाएँ और USFD से जाँच करें', rail_wear: 'रेल प्रोफ़ाइल मापें और ग्राइंडिंग की योजना बनाएँ',
  misalignment: 'गेज और संरेखण मापें, फास्टनिंग कसें', thermal_expansion: 'गर्म घंटों में गश्त करें, गिट्टी का कंधा भरा रखें',
  thermal_contraction: 'ठंडे घंटों में वेल्ड और जोड़ों की जाँच करें',
  buckling_risk: 'गर्मी के कारण गति प्रतिबंध लगाएँ और ट्रैक में मोड़ की जाँच करें',
  load_change: 'धुरी भार और लटकते स्लीपरों की जाँच करें', track_distortion: 'गति सीमित करें या यातायात रोकें, ट्रैक ज्यामिति मापें',
}
