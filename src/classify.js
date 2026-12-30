import { detectLanguage, classifyForeign, REPLIES } from './languages.js';

// Turns a guest message into topics, urgency and whether a repair is needed. Plain rules, no AI service.
const norm = (t) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\b(is|are|was|do|does|did|will|could|would) not\b/g, (_, v) => (v === 'will' ? "won't" : `${v}n't`));

const THING = "taps?|faucet|shower|toilet|loo|sink|basin|bath(?:tub)?|drain|pipes?|heating|heater|radiator|boiler|thermostat|air ?con(?:ditioning|ditioner)?|a\\/?c|aircon|fan|lights?|lamps?|bulbs?|shelf|shelves|tv|television|remote|kettle|locks?|doors?|door handle|handle|key ?cards?|windows?|sockets?|outlets?|plugs?|switch|fridge|minibar|bed|mattress|blinds?|curtains?|safe|wi-?fi|internet|phone in (?:the|my|our) room|hair ?dryer|ceiling|chair|desk|wardrobe|mirror|(?:smoke|fire) (?:alarm|detector)|water|power|electricity";
const FAULT = "broken?|broke|not working|isn't working|aren't working|not work|doesn't work|don't work|stopped working|won't|will not|can't (?:turn|open|close|shut|lock|get (?!up|down|out))|cannot (?:turn|open|close|shut|lock|get (?!up|down|out))|leak\\w*|drip\\w*|block(?:ed|ing)|clogged|stuck|jammed|crack\\w*|dead|flicker\\w*|overflow\\w*|flood\\w*|fell|fallen|falling|loose|spark(?:s|ed|ing|y)?|faulty|out of order|no longer|doesn't (?:turn|open|close|shut|lock|flush|come|heat|drain|stop)|isn't \\w+ing|aren't \\w+ing|cannot be (?:closed|locked|opened)|keeps? (?:turning|switching|going|running|tripping|beeping)|(?:gone|went) (?:off|out)|smashed|shattered|snapped|collapsed|burst|rattl\\w*|beep\\w*|chirp\\w*|buzzing|stone cold|not (?:heating|cooling|draining|closing|locking|flushing|turning)";
const PROBLEM = new RegExp(`\\b(?:${THING})\\b[^.!?]{0,60}\\b(?:${FAULT})\\b|\\b(?:${FAULT})\\b[^.!?]{0,40}\\b(?:${THING})\\b`);
const PROBLEM_ALONE = /\bonly (?:gives?|get|runs?|have|has) (?:us |me )?cold water\b|\b(?:bulb|light|lamp)s?\b[^.!?]{0,30}\b(?:has|have|is) (?:gone|blown|burnt out)\b|\b(?:is|are|been|getting) flooded\b|\bflooding\b|\bno (?:hot |running |cold )?(?:water|heating|heat|power|electricity|light|lights)\b|\bwater (?:is )?(?:coming|pouring|dripping|running) (?:through|from|out|down|in|under|all)|\b(?:room|it)(?:'s| is) (?:freezing|boiling|ice cold)|\b(?:needs? (?:fixing|repair\w*)|to be (?:fixed|repaired))\b|\bwater (?:is )?(?:only )?(?:cold|lukewarm)\b/;
const NOT_REPAIR = /\b(?:no|more|extra|need|missing|without|run out of|out of|any|some)\s+(?:\w+\s+)?(?:towels?|pillows?|blankets?|soap|shampoo|toilet paper|toilet roll|sheets?|hangers?)\b|\b(?:room|sheets?|bathroom|bedding|carpet|towels?)\b[^.!?]{0,25}\b(?:dirty|filthy|not (?:been )?clean(?:ed)?|unclean|smells?|stained)\b|\b(?:cockroach\w*|bed ?bugs?|mouse|mice|ants|insects?)\b/;

const PERSON_FELL = /\b(?:i|he|she|we|they|wife|husband|partner|mother|father|mum|mom|dad|son|daughter|friend|child|baby|guest|man|woman|someone|somebody|sister|brother|grandmother|grandfather|kid|boy|girl)(?:'s|'ve)? (?:has |have |had |just |is )*(?:fell|fallen|collapsed|passed out)\b(?! (?:asleep|in love|ill))/;
const SAFETY = /\bsmoke\b(?! (?:free|alarm (?:test|battery)|detector (?:test|battery)))|\bsmoking (?:socket|plug|outlet|heater|lamp)|\bsmell(?:s|ing)? (?:of |like )?(?:\w+ )?(?:gas|burning|smoke|burnt)|\b(?:gas|burning) smell|\bgas leak|\bon fire\b|\bfire\b(?! alarm\b[^.!?]{0,30}\b(?:beep|chirp|batter)|place| ?works| exit| door| station)|\bflames?\b|\bspark(?:s|ed|ing)\b(?! (?:water|wine))|\belectric(?:al)? shock|\bshocked me|\bgot a shock|\b(?:exposed|bare|live) (?:wire|wiring|cable)s?|\bbroken glass|\bglass (?:has )?(?:smashed|shattered|everywhere)|\b(?:shattered|smashed)\b|\b(?:injur\w+|bleeding|unconscious|fainted|(?<!\b(?:bed|chair|desk|shelf|wardrobe) (?:has |just )?)collapsed|concussion|ambulance|paramedic|chest pain|allergic reaction|choking|seizure|heart attack|can't breathe|trouble breathing|difficulty breathing)\b|\b(?:slipped|tripped|fell (?:over|down|in|on)|fallen (?:over|down))\b|\b(?:cut|burn(?:ed|t)?|scald(?:ed)?|hurt) (?:my|his|her|their|our|himself|herself|myself|the)\b|\b(?:get|be|been|got|getting) (?:badly )?(?:hurt|burned|burnt|scalded|electrocuted)\b|\bdanger\w*|\bunsafe\b|(?:\bnot|n't) (?:feel(?:ing)? )?safe\b|\bhazard\w*|\bemergency\b|\b(?:threaten\w*|attack\w*|assault\w*|intruder|weapon|knife)\b|\btrying to (?:get|break) in\w*|\bstranger\b|\bstuck in the (?:lift|elevator)|\btrapped\b|\bcarbon monoxide|\bscalding\b|\bwater\b[^.!?]{0,50}\b(?:socket|electric\w*|outlet|plug|light fitting|lamp)\b|\b(?:railing|balcony|ceiling|shelf|window)\b[^.!?]{0,30}\b(?:loose|falling|fall|fell|came off|coming (?:off|down)|collaps\w*)/;

const REFUND = /\bcharged?\b[^.!?]{0,20}\b(?:twice|two times|double)\b|\bfree (?:night|stay|of charge night)\b|\bmoney off\b|\brefund\w*|\bmoney (?:back|returned|refunded)\b|\b(?:compensat\w*|reimburse\w*)\b|\b(?:want|give|get|like|need)\b[^.!?]{0,25}\b(?:discount|money off|something off|partial credit)\b|\bcharged? (?:me |us )?(?:twice|double|too much|wrong\w*)|\bovercharged|(?:\bnot|n't) (?:be )?pay(?:ing)?\b[^.!?]{0,25}\b(?:for|full|this)\b|\b(?:take|knock)\b[^.!?]{0,20}\boff (?:the|my|our) (?:bill|price)|\bpay (?:me|us) back\b|\bwaive\b/;
const REFUND_DENIED = /(?:\bnot|n't|\bno) (?:\w+ )?(?:want|need|ask|expect|look|after)\w*(?: for)?(?: (?:a|an|any|the|my))? ?(?:refund|money back|compensation|discount)\b/g;

const NOISE = /\bnois(?:e|y|es)\b|\bloud(?:ly)?\b|\b(?:shouting|screaming|banging|partying|barking|drilling|hammering|thumping)\b|\bparty\b(?! of)|\bmusic\b|\bkeep(?:s|ing)? (?:us|me|the \w+) (?:awake|up)\b|\b(?:can't|cannot|couldn't) sleep\b/;
const LATE = /\b(?:arriv\w*|get(?:ting)? (?:there|in|to you)|be there|check(?:ing)? ?-?in|reach\w*|land\w*|coming)\b[^.!?]{0,60}\b(?:late|later|delay\w*|after (?:9|10|11|21|22)|midnight)\b|\b(?:late|later|delayed)\b[^.!?]{0,60}\b(?:arriv\w*|check ?-?in|get there|get in|be there|flight|train)\b|\b(?:flight|train|plane|bus|ferry|car)\b[^.!?]{0,40}\b(?:delay\w*|cancel\w*|late|broke\w* down)\b|\brunning (?:\w+ ){0,3}late\b|\bstuck in traffic\b|\b(?:won't|will not|can't)\b[^.!?]{0,20}\b(?:arrive|be there|get there|make it)\b[^.!?]{0,20}\b(?:until|till|before|by)\b|\bhold (?:my|our|the) (?:room|booking|reservation)\b/;
const EARLY = /\b(?:get|have|into|access)\b[^.!?]{0,15}\broom (?:before|earlier|early|sooner)\b|\bbefore (?:the )?(?:normal |usual |official |standard )?check-? ?in\b|\bearly check ?-?in\b|\bcheck(?:ing)? ?-?in\b[^.!?]{0,40}\b(?:early|earlier|before|sooner)\b|\b(?:arriv\w*|be there|get there|get in|land\w*|come)\b[^.!?]{0,40}\b(?:early|earlier)\b|\bearly\b[^.!?]{0,30}\b(?:arriv\w*|check)|\b(?:room|it)\b[^.!?]{0,20}\bready (?:by|for|early|earlier|before|sooner)\b/;
const LOST = /\b(?:lost|misplaced|mislaid)\b(?! (?:sleep|power|signal|heat\w*|connection))|\bleft (?:my|our|his|her|a|an|the|some)\b[^.!?]{0,50}\b(?:behind|in|at|on|under|there)\b|\bleft behind\b|\b(?:can't|cannot|couldn't) find (?:my|our|his|her)\b|\blost property\b|\bforgot(?:ten)? (?:my|our|a|to (?:pack|take))\b|\b(?:anyone|someone|you|staff) (?:found|find|handed in|seen)\b|\bhanded in\b/;
const ASK = /\b(?:what|where|when|which|who)\b[^.!]*\?|\b(?:what time|any chance|how (?:much|many|do|can|far|long|late)|do you (?:have|offer|serve|allow|know)|is there|are there|are (?:pets|dogs|children)|is (?:breakfast|parking|the (?:pool|gym|bar|restaurant|wifi|wi-fi|breakfast))|could you (?:tell|recommend|let me know|book|confirm)|(?:can|could) you (?:give|send|bring|call|tell|recommend|book|confirm)|can (?:i|we) (?:have|get|order|pay|park|bring|book|leave|store|check ?-?out|stay|extend|use|borrow)|wondering (?:if|whether|what|where)|recommend)\b/;

export function classify(raw) {
  const lang = detectLanguage(raw);
  if (lang !== 'en') return { lang, ...classifyForeign(raw) };
  const text = norm(raw);
  const money = text.replace(REFUND_DENIED, ' ');
  const fell = PERSON_FELL.test(text);
  const safety = fell || SAFETY.test(text);
  const broken = PROBLEM.test(fell ? text.replace(/\b(?:fell|fallen|collapsed)\b/g, '') : text) || PROBLEM_ALONE.test(text) || (safety && /\b(?:socket|outlet|wire|wiring|gas|window|glass|balcony|railing|ceiling|heater|lamp|kettle|light)\b/.test(text));
  const service = NOT_REPAIR.test(text);
  const refund = REFUND.test(money);
  const topics = [];
  if (safety) topics.push('safety');
  if (broken || service) topics.push('room_problem');
  if (NOISE.test(text)) topics.push('noise');
  if (EARLY.test(text)) topics.push('early_checkin');
  if (LATE.test(text)) topics.push('late_arrival');
  if (refund) topics.push('refund');
  if (LOST.test(text)) topics.push('lost_property');
  const sure = topics.length > 0 || ASK.test(text);
  if (ASK.test(text) && !topics.some((t) => ['early_checkin', 'lost_property'].includes(t))) topics.push('question');
  if (!topics.length) topics.push('question');
  return { topics, escalate: safety || refund, repair: broken, urgent: safety, sure };
}

// One honest reply that covers every topic. It never promises money or invents hotel facts.
export function writeReply({ topics, repair, urgent, lang }, { room, guest } = {}) {
  const has = (t) => topics.includes(t);
  const say = REPLIES[lang];
  if (say) {
    const order = ['safety', 'room_problem', 'noise', 'late_arrival', 'early_checkin', 'refund', 'lost_property', 'question'];
    return [`${say.hello}${guest ? ` ${guest}` : ''}, ${say.thanks}`, ...order.filter(has).map((t) => (t === 'room_problem' && repair && room ? say.repair : say[t]))].join(' ');
  }
  const out = [`Hello${guest ? ` ${guest}` : ''}, thank you for your message.`];
  const where = room ? ` to room ${room}` : '';
  if (has('safety')) out.push('Your safety comes first. Please keep well away from anything dangerous, and if anyone is hurt or in immediate danger call the emergency services now. I have alerted the manager as urgent.');
  if (has('room_problem')) {
    if (repair && room) out.push(`I am sorry about the problem in your room. I am arranging for our repair person to come${where} as soon as possible.`);
    else out.push('I am sorry about the problem with your room. I have passed this to our team so they can put it right.');
  }
  if (has('noise')) out.push('I am sorry about the noise. I have asked our team to look into it.');
  if (has('late_arrival')) out.push('Thank you for telling us about your late arrival. I have noted it on your booking.');
  if (has('early_checkin')) out.push('I have noted that you would like to check in early. We will give you a suitable room as soon as one is free and clean, but I cannot guarantee an early time.');
  if (has('refund')) out.push('Only a manager can decide on requests about money, so I have passed yours to the manager to review. I cannot confirm the outcome myself.');
  if (has('lost_property')) out.push('I am sorry you are missing something. I have asked our team to look for it, and we will contact you if it is found.');
  if (has('question')) out.push('I have passed your question to our reception team, who will confirm the details with you.');
  if (urgent) out.push('Please tell us straight away if anything changes.');
  return out.join(' ');
}
