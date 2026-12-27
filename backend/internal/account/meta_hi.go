package account

// Hindi names for the reference data of GET /v1/meta. The English name (or the
// key, for key-name lists) stays the stored value; the app shows the Hindi name
// when its language is Hindi and falls back to English for anything missing.
// TestMetaHindiIsComplete fails when an entry is added without its Hindi name.

type metaHindi struct {
	States         map[string]string `json:"states"`
	Interests      map[string]string `json:"interests"`
	InterestGroups map[string]string `json:"interestGroups"`
	Categories     map[string]string `json:"categories"`
	StarterPrompts map[string]string `json:"starterPrompts"`
	ClubCategories map[string]string `json:"clubCategories"`
	ComplimentTags map[string]string `json:"complimentTags"`
	// PresetClubRules is keyed by the English rule, which is what a club stores.
	PresetClubRules map[string]string `json:"presetClubRules"`
}

var hindi = metaHindi{
	States: map[string]string{
		"Andhra Pradesh": "आंध्र प्रदेश", "Arunachal Pradesh": "अरुणाचल प्रदेश", "Assam": "असम", "Bihar": "बिहार",
		"Chhattisgarh": "छत्तीसगढ़", "Goa": "गोवा", "Gujarat": "गुजरात", "Haryana": "हरियाणा",
		"Himachal Pradesh": "हिमाचल प्रदेश", "Jharkhand": "झारखंड", "Karnataka": "कर्नाटक", "Kerala": "केरल",
		"Madhya Pradesh": "मध्य प्रदेश", "Maharashtra": "महाराष्ट्र", "Manipur": "मणिपुर", "Meghalaya": "मेघालय",
		"Mizoram": "मिज़ोरम", "Nagaland": "नागालैंड", "Odisha": "ओडिशा", "Punjab": "पंजाब", "Rajasthan": "राजस्थान",
		"Sikkim": "सिक्किम", "Tamil Nadu": "तमिलनाडु", "Telangana": "तेलंगाना", "Tripura": "त्रिपुरा",
		"Uttar Pradesh": "उत्तर प्रदेश", "Uttarakhand": "उत्तराखंड", "West Bengal": "पश्चिम बंगाल",
		"Andaman and Nicobar Islands": "अंडमान और निकोबार द्वीप समूह", "Chandigarh": "चंडीगढ़",
		"Dadra and Nagar Haveli and Daman and Diu": "दादरा और नगर हवेली तथा दमन और दीव", "Delhi": "दिल्ली",
		"Jammu and Kashmir": "जम्मू और कश्मीर", "Ladakh": "लद्दाख", "Lakshadweep": "लक्षद्वीप", "Puducherry": "पुदुचेरी",
	},
	InterestGroups: map[string]string{
		"Music": "संगीत", "Movies and shows": "फ़िल्में और शो", "Sports and fitness": "खेल और फ़िटनेस",
		"Gaming and tech": "गेमिंग और टेक", "Learning and work": "पढ़ाई और काम", "Arts and reading": "कला और पढ़ना",
		"Food and travel": "खाना और घूमना", "Life": "ज़िंदगी",
	},
	Interests: map[string]string{
		"Bollywood music": "बॉलीवुड संगीत", "Indie music": "इंडी संगीत", "Classical music": "शास्त्रीय संगीत",
		"Hip-hop": "हिप-हॉप", "K-pop": "के-पॉप", "Punjabi music": "पंजाबी संगीत", "Ghazals": "ग़ज़लें", "Singing": "गाना गाना",
		"Playing guitar": "गिटार बजाना", "Old Hindi songs": "पुराने हिंदी गाने",

		"Movies": "फ़िल्में", "Bollywood": "बॉलीवुड", "South Indian cinema": "दक्षिण भारतीय सिनेमा", "Web series": "वेब सीरीज़",
		"Anime": "एनीमे", "K-dramas": "के-ड्रामा", "Stand-up comedy": "स्टैंड-अप कॉमेडी", "Documentaries": "डॉक्यूमेंट्री",
		"Reality TV": "रियलिटी टीवी", "Theatre": "रंगमंच",

		"Cricket": "क्रिकेट", "Football": "फ़ुटबॉल", "Badminton": "बैडमिंटन", "Kabaddi": "कबड्डी", "Chess": "शतरंज",
		"Gym": "जिम", "Yoga": "योग", "Running": "दौड़ना", "Cycling": "साइकिल चलाना", "Basketball": "बास्केटबॉल", "Tennis": "टेनिस",

		"Mobile gaming": "मोबाइल गेमिंग", "BGMI": "बीजीएमआई", "PC gaming": "पीसी गेमिंग", "Esports": "ई-स्पोर्ट्स",
		"Coding": "कोडिंग", "Gadgets": "गैजेट", "AI": "एआई", "Startups": "स्टार्टअप", "Design": "डिज़ाइन", "Crypto": "क्रिप्टो",

		"Learning English": "अंग्रेज़ी सीखना", "Learning languages": "भाषाएँ सीखना", "UPSC": "यूपीएससी",
		"Exam prep": "परीक्षा की तैयारी", "Career advice": "करियर सलाह", "Public speaking": "मंच पर बोलना",
		"Studying abroad": "विदेश में पढ़ाई", "Finance": "पैसों की समझ", "Science": "विज्ञान", "History": "इतिहास",

		"Books": "किताबें", "Poetry": "कविता", "Shayari": "शायरी", "Writing": "लिखना", "Photography": "फ़ोटोग्राफ़ी",
		"Drawing": "चित्र बनाना", "Dance": "नाच", "Podcasts": "पॉडकास्ट", "Fashion": "फ़ैशन", "Crafts": "हस्तकला",

		"Cooking": "खाना बनाना", "Street food": "स्ट्रीट फ़ूड", "Chai": "चाय", "Coffee": "कॉफ़ी", "Baking": "बेकिंग",
		"Travel": "घूमना", "Road trips": "रोड ट्रिप", "Trekking": "ट्रेकिंग", "Mountains": "पहाड़", "Beaches": "समुद्र तट",

		"Late-night talks": "देर रात की बातें", "Friendship": "दोस्ती", "Relationships": "रिश्ते",
		"Mental wellness": "मन की सेहत", "Spirituality": "अध्यात्म", "Astrology": "ज्योतिष", "Pets": "पालतू जानवर",
		"Family": "परिवार", "Memes": "मीम", "Hostel life": "हॉस्टल की ज़िंदगी", "Night owls": "रात में जागने वाले",
		"Early birds": "सुबह जल्दी उठने वाले",
	},
	Categories: map[string]string{
		"chat": "बस बातचीत", "advice": "सलाह", "language": "भाषा का अभ्यास", "stories": "कहानियाँ", "music": "संगीत",
		"movies": "फ़िल्में और शो", "sports": "खेल", "gaming": "गेमिंग", "study": "पढ़ाई और परीक्षा",
		"career": "काम और करियर", "tech": "टेक", "relationships": "रिश्ते", "wellness": "मन और सेहत", "food": "खाना",
		"travel": "घूमना", "other": "कुछ और",
	},
	StarterPrompts: map[string]string{
		"advice": "सलाह लें", "language": "भाषा का अभ्यास करें", "chat": "बस बातचीत", "story": "कोई कहानी सुनाओ",
		"wake": "मुझे जगा दो",
	},
	ClubCategories: map[string]string{
		"languages": "भाषाएँ", "music": "संगीत", "gaming": "गेमिंग", "advice": "सलाह", "tech": "टेक",
		"lifestyle": "लाइफ़स्टाइल", "movies": "फ़िल्में और शो", "sports": "खेल", "study": "पढ़ाई", "other": "और",
	},
	PresetClubRules: map[string]string{
		"Be kind and respectful.": "विनम्र रहें और सबका सम्मान करें।",
		"No sexual content.":      "अश्लील सामग्री नहीं।",
		"No hate or harassment.":  "नफ़रत या उत्पीड़न नहीं।",
		"Don't share personal details such as phone numbers or addresses.": "फ़ोन नंबर या पते जैसी निजी जानकारी साझा न करें।",
		"No recording of rooms or calls.":                                  "रूम या कॉल की रिकॉर्डिंग नहीं।",
		"No spam or self-promotion.":                                       "स्पैम या अपना प्रचार नहीं।",
		"Stay on topic.":                                                   "विषय पर बने रहें।",
		"Listen when others are speaking.":                                 "जब दूसरे बोल रहे हों तो सुनें।",
	},
	ComplimentTags: map[string]string{
		"great_listener": "ध्यान से सुनते हैं", "funny": "मज़ेदार", "kind": "नेकदिल", "helped_language": "भाषा में मदद की",
	},
}
