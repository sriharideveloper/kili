import type { LanguageCode, MartialModule, ModuleId, StanceDefinition } from '../types';
import { EXPANDED_STANCES } from './expandedForms';
import { EXTRA_STANCES } from './extraModules';

export const LANGUAGES: Array<{ code: LanguageCode; label: string; short: string }> = [
  { code: 'en-IN', label: 'English', short: 'EN' },
  { code: 'ml-IN', label: 'മലയാളം', short: 'ML' },
  { code: 'hi-IN', label: 'हिन्दी', short: 'HI' },
];

export const MODULES: MartialModule[] = [
  {
    id: 'kalaripayattu',
    name: 'Kalaripayattu',
    shortLabel: 'Kalari',
    region: 'Kerala • Ashta Vadivu',
    status: 'active',
    badgeLabel: '8 Vadivus',
    indicTitle: { 'en-IN': 'കളരി', 'ml-IN': 'കളരി', 'hi-IN': 'कलरि' },
    summary: 'Foundational animal stances — breath, root, and low geometry.',
    stanceCount: 8,
  },
  {
    id: 'silambam',
    name: 'Silambam',
    shortLabel: 'Silambam',
    region: 'Tamil Nadu • Staff Guard',
    status: 'active',
    badgeLabel: '8 Nilais',
    indicTitle: { 'en-IN': 'സിലംബം', 'ml-IN': 'സിലംബം', 'hi-IN': 'सिलंबम' },
    summary: 'Coiled footwork and crisp staff guard alignment.',
    stanceCount: 8,
  },
  {
    id: 'gatka',
    name: 'Gatka',
    shortLabel: 'Gatka',
    region: 'Punjab • Pentra',
    status: 'active',
    badgeLabel: '8 Pentras',
    indicTitle: { 'en-IN': 'गतका', 'ml-IN': 'ഗട്ക', 'hi-IN': 'गतका' },
    summary: 'Balanced pentra stepping and shield-line posture.',
    stanceCount: 8,
  },
  {
    id: 'gym',
    name: 'Gym Form',
    shortLabel: 'Gym Form',
    region: 'Strength • Form Check',
    status: 'active',
    badgeLabel: '8 Lifts',
    indicTitle: { 'en-IN': 'शक्ति', 'ml-IN': 'ശക്തി', 'hi-IN': 'शक्ति' },
    summary: 'Joint-safe squats, hinges, planks, and lunges tracked live.',
    stanceCount: 8,
  },
  {
    id: 'defence',
    name: 'Self-Defence',
    shortLabel: 'Defence',
    region: "Women's Safety • Practical",
    status: 'active',
    badgeLabel: '8 Guards',
    indicTitle: { 'en-IN': 'रक्षा', 'ml-IN': 'രക്ഷ', 'hi-IN': 'रक्षा' },
    summary: 'Open-palm boundary, elbow shield, and anti-grab balance built for real safety.',
    stanceCount: 8,
  },
];

const KALARI_STANCES: StanceDefinition[] = [
  {
    id: 'gaja',
    moduleId: 'kalaripayattu',
    name: 'Gaja Vadivu',
    sanskrit: 'Elephant Stance',
    holdSeconds: 3,
    localized: {
      'en-IN': {
        title: 'Gaja Vadivu',
        subtitle: 'Elephant • Deep grounded lunge',
        cueHint: 'Drop low into your front knee and extend your lead arm like a trunk.',
        praise: 'Steady as the elephant—your root is locked into the earth.',
      },
      'ml-IN': {
        title: 'ഗജ വടിവ്',
        subtitle: 'ആന നില • ആഴമേറിയ ചുവട്',
        cueHint: 'മുൻകാൽ താഴ്ത്തി, മുൻകൈ തുമ്പിക്കൈ പോലെ നീട്ടി ഉറച്ചുനിൽക്കൂ.',
        praise: 'ഗജം പോലെ ഉറച്ച നില—നല്ല ഭാരം തറയിൽ ഉറപ്പിച്ചു.',
      },
      'hi-IN': {
        title: 'गज वडिवु',
        subtitle: 'हाथी मुद्रा • गहरा स्थिर लंज',
        cueHint: 'आगे का घुटना और नीचे झुकाएं और हाथ को सूंड की तरह आगे बढ़ाएं।',
        praise: 'हाथी की तरह स्थिर—आपकी जड़ें धरती में मजबूती से जमी हैं।',
      },
    },
    metrics: [
      {
        id: 'front_knee',
        label: 'Front Knee',
        target: 96,
        tolerance: 18,
        unit: 'deg',
        weight: 0.34,
        anchorLandmark: 'frontKnee',
        cues: {
          'en-IN': {
            low: 'Rise slightly out of the front knee so your thigh stays parallel.',
            high: 'Sink your front knee lower—root deeper into the floor like Gaja Vadivu.',
          },
          'ml-IN': {
            low: 'മുൻകാൽ ചെറുതായി ഉയർത്തി തുട തറയ്ക്ക് സമാന്തരമാക്കൂ.',
            high: 'മുൻകാൽ കൂടുതൽ താഴ്ത്തി ഗജ വടിവിൽ തറയിലേക്ക് ഉറയ്ക്കൂ.',
          },
          'hi-IN': {
            low: 'आगे का घुटना थोड़ा ऊपर उठाएं ताकि जांघ संतुलित रहे।',
            high: 'आगे का घुटना और नीचे झुकाएं—गज वडिवु की तरह जमीन से जुड़ें।',
          },
        },
      },
      {
        id: 'back_leg',
        label: 'Back Leg',
        target: 168,
        tolerance: 18,
        unit: 'deg',
        weight: 0.24,
        anchorLandmark: 'backKnee',
        cues: {
          'en-IN': {
            low: 'Drive your back heel down and straighten the trailing leg fully.',
            high: 'Soften the back knee just a touch while keeping it powerful.',
          },
          'ml-IN': {
            low: 'പിൻകാൽ നേരെയാക്കി കുതികാൽ തറയിൽ ഉറപ്പിക്കൂ.',
            high: 'പിൻകാൽ ശക്തിയോടെ തന്നെ ചെറുതായി അയച്ചിടൂ.',
          },
          'hi-IN': {
            low: 'पीछे की एड़ी जमीन में दबाएं और पिछला पैर सीधा रखें।',
            high: 'पीछे के घुटने को मजबूत रखते हुए हल्का सा स्वाभाविक रखें।',
          },
        },
      },
      {
        id: 'torso_tilt',
        label: 'Spine Tilt',
        target: 18,
        tolerance: 16,
        unit: 'deg',
        weight: 0.2,
        anchorLandmark: 'shoulder',
        cues: {
          'en-IN': {
            low: 'Lean your chest slightly forward over the lead hip to lengthen the lunge.',
            high: 'Lift your chest and crown taller—keep your spine proud and long.',
          },
          'ml-IN': {
            low: 'നെഞ്ച് മുൻകാലിലേക്ക് ചെറുതായി മുന്നോട്ട് കൊണ്ടുവരൂ.',
            high: 'നെഞ്ച് ഉയർത്തി നട്ടെല്ല് നേരെയാക്കി നിൽക്കൂ.',
          },
          'hi-IN': {
            low: 'अपनी छाती को थोड़ा आगे झुकाकर लंज को लंबा करें।',
            high: 'छाती उठाएं और रीढ़ को लंबा व सीधा रखें।',
          },
        },
      },
      {
        id: 'trunk_arm',
        label: 'Lead Arm',
        target: 166,
        tolerance: 22,
        unit: 'deg',
        weight: 0.22,
        anchorLandmark: 'frontElbow',
        cues: {
          'en-IN': {
            low: 'Extend your front arm forward like the elephant trunk with focused gaze.',
            high: 'Hold your extended arm steady at shoulder height.',
          },
          'ml-IN': {
            low: 'മുൻകൈ ആനയുടെ തുമ്പിക്കൈ പോലെ മുന്നോട്ട് നീട്ടിപ്പിടിക്കൂ.',
            high: 'നീട്ടിയ കൈ തോളുയരത്തിൽ ഉറപ്പിച്ചു പിടിക്കൂ.',
          },
          'hi-IN': {
            low: 'आगे का हाथ हाथी की सूंड की तरह आगे सीधा बढ़ाएं।',
            high: 'आगे बढ़े हुए हाथ को कंधे की सीध में स्थिर रखें।',
          },
        },
      },
    ],
  },
  {
    id: 'ashwa',
    moduleId: 'kalaripayattu',
    name: 'Ashwa Vadivu',
    sanskrit: 'Horse Stance',
    holdSeconds: 3,
    localized: {
      'en-IN': {
        title: 'Ashwa Vadivu',
        subtitle: 'Horse • Wide low squat',
        cueHint: 'Widen your feet, drop both hips evenly, and keep your spine tall.',
        praise: 'Powerful horse stance—balanced, wide, and unshakable.',
      },
      'ml-IN': {
        title: 'അശ്വ വടിവ്',
        subtitle: 'കുതിര നില • വീതിയേറിയ താഴ്ന്ന ഇരിപ്പ്',
        cueHint: 'കാലുകൾ വിടർത്തി ഇടുപ്പ് സമമായി താഴ്ത്തി നട്ടെല്ല് നേരെയാക്കൂ.',
        praise: 'ഉജ്ജ്വലമായ അശ്വ വടിവ്—നല്ല സമനിലയും ശക്തിയും.',
      },
      'hi-IN': {
        title: 'अश्व वडिवु',
        subtitle: 'घोड़ा मुद्रा • चौड़ा नीचा स्क्वाट',
        cueHint: 'पैर चौड़े रखें, कूल्हे बराबर नीचे उतारें और रीढ़ सीधी रखें।',
        praise: 'शानदार अश्व वडिवु—संतुलित, चौड़ा और अडिग।',
      },
    },
    metrics: [
      {
        id: 'left_knee',
        label: 'Left Knee',
        target: 102,
        tolerance: 18,
        unit: 'deg',
        weight: 0.28,
        anchorLandmark: 'leftKnee',
        cues: {
          'en-IN': {
            low: 'Lift slightly through the left thigh to keep both sides even.',
            high: 'Sit deeper into your left knee—level out your horse squat.',
          },
          'ml-IN': {
            low: 'ഇടതുകാൽ ചെറുതായി ഉയർത്തി ഇരുവശവും സമമാക്കൂ.',
            high: 'ഇടതുകാൽ കൂടുതൽ താഴ്ത്തി അശ്വ നിലയിൽ ഉറച്ചു ഇരിക്കൂ.',
          },
          'hi-IN': {
            low: 'बांया पैर थोड़ा ऊपर उठाकर दोनों तरफ संतुलन बनाएं।',
            high: 'बांए घुटने में थोड़ा और नीचे बैठें।',
          },
        },
      },
      {
        id: 'right_knee',
        label: 'Right Knee',
        target: 102,
        tolerance: 18,
        unit: 'deg',
        weight: 0.28,
        anchorLandmark: 'rightKnee',
        cues: {
          'en-IN': {
            low: 'Lift slightly through the right thigh to keep both sides even.',
            high: 'Sink lower into your right knee so both hips share the weight.',
          },
          'ml-IN': {
            low: 'വലതുകാൽ ചെറുതായി ഉയർത്തി ഇരുവശവും സമമാക്കൂ.',
            high: 'വലതുകാൽ താഴ്ത്തി ഭാരം ഇരു കാലുകളിലും സമമാക്കൂ.',
          },
          'hi-IN': {
            low: 'दांया पैर थोड़ा ऊपर उठाकर दोनों ओर समान रखें।',
            high: 'दांए घुटने में नीचे उतरें ताकि वजन दोनों पैरों पर रहे।',
          },
        },
      },
      {
        id: 'stance_width',
        label: 'Stance Width',
        target: 2.0,
        tolerance: 0.55,
        unit: 'ratio',
        weight: 0.2,
        anchorLandmark: 'hip',
        cues: {
          'en-IN': {
            low: 'Step your feet wider apart for a stronger Ashwa base.',
            high: 'Draw your feet slightly closer so knees stay above ankles.',
          },
          'ml-IN': {
            low: 'കാലുകൾ കുറച്ചുകൂടി വിടർത്തി ഉറച്ച അടിത്തറ ഒരുക്കൂ.',
            high: 'കാലുകൾ ചെറുതായി അടുപ്പിച്ച് മുട്ട് കണങ്കാലിന് മുകളിൽ നിർത്തൂ.',
          },
          'hi-IN': {
            low: 'मजबूत आधार के लिए दोनों पैर थोड़े और चौड़े करें।',
            high: 'पैरों को थोड़ा पास लाएं ताकि घुटने टखनों के ऊपर रहें।',
          },
        },
      },
      {
        id: 'torso_tilt',
        label: 'Spine Upright',
        target: 8,
        tolerance: 14,
        unit: 'deg',
        weight: 0.24,
        anchorLandmark: 'shoulder',
        cues: {
          'en-IN': {
            low: 'Keep your torso softly centered over your hips.',
            high: 'Lift your chest upright—stop leaning forward in the squat.',
          },
          'ml-IN': {
            low: 'ശരീരം ഇടുപ്പിന് മുകളിൽ നേരെ നിർത്തൂ.',
            high: 'നെഞ്ച് ഉയർത്തി നട്ടെല്ല് നേരെയാക്കി മുന്നോട്ട് ചായാതിരിക്കൂ.',
          },
          'hi-IN': {
            low: 'धड़ को कूल्हों के ठीक ऊपर केंद्रित रखें।',
            high: 'छाती सीधी उठाएं—स्क्वाट में आगे न झुकें।',
          },
        },
      },
    ],
  },
  {
    id: 'simha',
    moduleId: 'kalaripayattu',
    name: 'Simha Vadivu',
    sanskrit: 'Lion Stance',
    holdSeconds: 3,
    localized: {
      'en-IN': {
        title: 'Simha Vadivu',
        subtitle: 'Lion • Open chest, poised coils',
        cueHint: 'Keep your chest open, staggered legs coiled, and guard raised sharp.',
        praise: 'Fierce and composed—true lion presence across the kalari floor.',
      },
      'ml-IN': {
        title: 'സിംഹ വടിവ്',
        subtitle: 'സിംഹ നില • തുറന്ന നെഞ്ച്, ഉണർന്ന കാവൽ',
        cueHint: 'നെഞ്ച് തുറന്ന്, കാലുകൾ വളച്ച് കൈകൾ കാവലായി ഉയർത്തൂ.',
        praise: 'ഗാംഭീര്യമുള്ള സിംഹ വടിവ്—മനോഹരമായ ഉണർവ്.',
      },
      'hi-IN': {
        title: 'सिंह वडिवु',
        subtitle: 'सिंह मुद्रा • खुली छाती, सतर्क पहरा',
        cueHint: 'छाती खुली रखें, पैर स्प्रिंग जैसे रखें और हाथ गार्ड पर उठाएं।',
        praise: 'दमदार और शांत—सच्ची सिंह मुद्रा का प्रभाव।',
      },
    },
    metrics: [
      {
        id: 'front_knee',
        label: 'Lead Knee',
        target: 112,
        tolerance: 18,
        unit: 'deg',
        weight: 0.28,
        anchorLandmark: 'frontKnee',
        cues: {
          'en-IN': {
            low: 'Raise the front knee slightly to stay spring-loaded like a lion.',
            high: 'Bend your lead knee more to coil power for the pounce.',
          },
          'ml-IN': {
            low: 'മുൻകാൽ ചെറുതായി ഉയർത്തി കുതിക്കാൻ തയ്യാറായി നിൽക്കൂ.',
            high: 'മുൻകാൽ കൂടുതൽ വളച്ച് സിംഹത്തെപ്പോലെ ശക്തി സംഭരിക്കൂ.',
          },
          'hi-IN': {
            low: 'आगे का घुटना थोड़ा उठाकर छलांग के लिए तैयार रहें।',
            high: 'शक्ति समेटने के लिए आगे का घुटना और मोड़ें।',
          },
        },
      },
      {
        id: 'back_knee',
        label: 'Rear Knee',
        target: 146,
        tolerance: 20,
        unit: 'deg',
        weight: 0.22,
        anchorLandmark: 'backKnee',
        cues: {
          'en-IN': {
            low: 'Lengthen your rear leg slightly for an agile, diagonal frame.',
            high: 'Keep a soft athletic bend in the rear knee so you stay ready.',
          },
          'ml-IN': {
            low: 'പിൻകാൽ ചെറുതായി നീട്ടി ചലനസന്നദ്ധത വർദ്ധിപ്പിക്കൂ.',
            high: 'പിൻകാൽ ചെറുതായി വളച്ച് കുതിപ്പിന് തയ്യാറാക്കൂ.',
          },
          'hi-IN': {
            low: 'फुर्तीले संतुलन के लिए पिछला पैर थोड़ा सीधा करें।',
            high: 'पीछे के घुटने में हल्का लचीलापन रखें।',
          },
        },
      },
      {
        id: 'torso_tilt',
        label: 'Open Chest',
        target: 10,
        tolerance: 15,
        unit: 'deg',
        weight: 0.24,
        anchorLandmark: 'shoulder',
        cues: {
          'en-IN': {
            low: 'Center your ribs over your hips with a poised heart.',
            high: 'Open your chest upright—hold the lion gaze high.',
          },
          'ml-IN': {
            low: 'നെഞ്ച് ഇടുപ്പിന് മുകളിൽ സമനിലയിൽ നിർത്തൂ.',
            high: 'നെഞ്ച് ഉയർത്തി തുറന്ന് നോട്ടം നേരെയാക്കൂ.',
          },
          'hi-IN': {
            low: 'शरीर को कूल्हों के ऊपर संतुलित रखें।',
            high: 'छाती खोलें और सीधा ऊपर उठाकर निगाह तेज रखें।',
          },
        },
      },
      {
        id: 'guard_arms',
        label: 'Lion Guard',
        target: 105,
        tolerance: 24,
        unit: 'deg',
        weight: 0.26,
        anchorLandmark: 'frontElbow',
        cues: {
          'en-IN': {
            low: 'Lift and open your guard elbows out like coiled claws.',
            high: 'Bend both elbows sharper to bring your lion guard closer.',
          },
          'ml-IN': {
            low: 'കൈമുട്ടുകൾ ചെറുതായി തുറന്ന് കാവൽ ശക്തമാക്കൂ.',
            high: 'കൈമുട്ടുകൾ വളച്ച് സിംഹ നഖം പോലെ ഉയർത്തിപ്പിടിക്കൂ.',
          },
          'hi-IN': {
            low: 'कोहनियां थोड़ी खोलकर गार्ड को सक्रिय रखें।',
            high: 'दोनों कोहनियां मोड़कर शेर के पंजे जैसा गार्ड बनाएं।',
          },
        },
      },
    ],
  },
  {
    id: 'kukkuda',
    moduleId: 'kalaripayattu',
    name: 'Kukkuda Vadivu',
    sanskrit: 'Rooster Stance',
    holdSeconds: 3,
    localized: {
      'en-IN': {
        title: 'Kukkuda Vadivu',
        subtitle: 'Rooster • Tall, sharp guard',
        cueHint: 'Stand tall, draw your elbows sharp at ribs, and stay alert.',
        praise: 'Crisp and poised—sharp guard and quiet balance in Kukkuda Vadivu.',
      },
      'ml-IN': {
        title: 'കുക്കുട വടിവ്',
        subtitle: 'പൂവൻ നില • ഉയർന്ന സമനില, മൂർച്ചയുള്ള കാവൽ',
        cueHint: 'നിവർന്നുനിന്ന് കൈമുട്ടുകൾ നെഞ്ചിനോട് ചേർത്ത് മൂർച്ചയുള്ള കാവൽ പിടിക്കൂ.',
        praise: 'വളരെ കൃത്യമായ കുക്കുട വടിവ്—തികഞ്ഞ സമനില.',
      },
      'hi-IN': {
        title: 'कुक्कुड वडिवु',
        subtitle: 'मुर्गा मुद्रा • ऊंचा संतुलन, तीखा गार्ड',
        cueHint: 'सीधे खड़े रहें, कोहनियां तीखी मोड़ें और पूरी तरह सतर्क रहें।',
        praise: 'सटीक और शांत—कुक्कुड वडिवु में शानदार संतुलन।',
      },
    },
    metrics: [
      {
        id: 'stance_knee',
        label: 'Base Knee',
        target: 162,
        tolerance: 18,
        unit: 'deg',
        weight: 0.28,
        anchorLandmark: 'backKnee',
        cues: {
          'en-IN': {
            low: 'Rise taller through your standing leg—stay light on the balls of the feet.',
            high: 'Keep a micro-bend in your knee so your balance stays alive.',
          },
          'ml-IN': {
            low: 'നിൽക്കുന്ന കാൽ നിവർത്തി ഉയർന്ന സമനില നേടൂ.',
            high: 'കാൽമുട്ട് പൂർണ്ണമായി പൂട്ടാതെ ചെറുതായി അയച്ചിടൂ.',
          },
          'hi-IN': {
            low: 'आधार पैर को थोड़ा सीधा कर ऊंचे खड़े हों।',
            high: 'संतुलन जीवंत रखने के लिए घुटने में हल्का लचीलापन रखें।',
          },
        },
      },
      {
        id: 'torso_tilt',
        label: 'Tall Spine',
        target: 5,
        tolerance: 12,
        unit: 'deg',
        weight: 0.26,
        anchorLandmark: 'shoulder',
        cues: {
          'en-IN': {
            low: 'Stack head, ribs, and pelvis in one clean line.',
            high: 'Lengthen straight up through the crown—do not lean forward.',
          },
          'ml-IN': {
            low: 'തലയും നെഞ്ചും ഇടുപ്പും ഒരേ നേർരേഖയിലാക്കൂ.',
            high: 'നട്ടെല്ല് പൂർണ്ണമായി നിവർത്തി ഉയർന്നു നിൽക്കൂ.',
          },
          'hi-IN': {
            low: 'सिर, छाती और कूल्हे एक सीधी रेखा में रखें।',
            high: 'आगे झुकना रोकें और सिर के ऊपर से सीधा लंबा हों।',
          },
        },
      },
      {
        id: 'elbow_guard',
        label: 'Sharp Guard',
        target: 82,
        tolerance: 22,
        unit: 'deg',
        weight: 0.3,
        anchorLandmark: 'frontElbow',
        cues: {
          'en-IN': {
            low: 'Unfold your forearms slightly to guard the midline cleanly.',
            high: 'Tuck your elbows sharper and fold your hands up in rooster guard.',
          },
          'ml-IN': {
            low: 'കൈകൾ ചെറുതായി മുന്നോട്ട് തുറന്ന് മധ്യരേഖ കാക്കൂ.',
            high: 'കൈമുട്ടുകൾ മൂർച്ചയോടെ മടക്കി കാവൽ ഉയർത്തൂ.',
          },
          'hi-IN': {
            low: 'हाथों को थोड़ा खोलकर बीच की रक्षा लाइन संभालें।',
            high: 'कोहनियां तीखी मोड़कर मुर्गा गार्ड ऊपर उठाएं।',
          },
        },
      },
      {
        id: 'stance_width',
        label: 'Foot Base',
        target: 1.05,
        tolerance: 0.45,
        unit: 'ratio',
        weight: 0.16,
        anchorLandmark: 'hip',
        cues: {
          'en-IN': {
            low: 'Give yourself a hip-width base so your balance feels effortless.',
            high: 'Narrow your feet inward to gather your center line.',
          },
          'ml-IN': {
            low: 'കാലുകൾ ഇടുപ്പളവിൽ നിർത്തി സമനില ഉറപ്പിക്കൂ.',
            high: 'കാലുകൾ ചെറുതായി അടുപ്പിച്ച് കേന്ദ്രരേഖയിൽ ഉറയ്ക്കൂ.',
          },
          'hi-IN': {
            low: 'संतुलन के लिए पैरों को कमर की चौड़ाई जितना रखें।',
            high: 'पैर थोड़े करीब लाकर केंद्र रेखा को समेटें।',
          },
        },
      },
    ],
  },
];

export const STANCES: StanceDefinition[] = [...KALARI_STANCES, ...EXTRA_STANCES, ...EXPANDED_STANCES];

export const STANCES_BY_MODULE: Record<ModuleId, StanceDefinition[]> = {
  kalaripayattu: STANCES.filter((s) => s.moduleId === 'kalaripayattu'),
  silambam: STANCES.filter((s) => s.moduleId === 'silambam'),
  gatka: STANCES.filter((s) => s.moduleId === 'gatka'),
  gym: STANCES.filter((s) => s.moduleId === 'gym'),
  defence: STANCES.filter((s) => s.moduleId === 'defence'),
};

export const STANCE_BY_ID: Record<string, StanceDefinition> = Object.fromEntries(
  STANCES.map((s) => [s.id, s]),
);
