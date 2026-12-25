package safety

// reasonTemplate is a moderator's templated reason: the rule that was broken and
// the text the user sees on the R3 screen, in English and Hindi.
type reasonTemplate struct {
	Rule string `json:"rule"`
	EN   string `json:"en"`
	HI   string `json:"hi"`
}

// templates are keyed by templateKey in POST /admin/cases/{id}/action.
var templates = map[string]reasonTemplate{
	"underage": {"Age requirement (18+)",
		"ShyPy is only for people aged 18 or older. We found signs that this account belongs to someone under 18.",
		"ShyPy केवल 18 वर्ष या उससे अधिक उम्र के लोगों के लिए है। हमें संकेत मिले कि यह खाता 18 वर्ष से कम उम्र के व्यक्ति का है।"},
	"sexual": {"No sexual content",
		"Sexual content or sexual requests aren't allowed on ShyPy.",
		"ShyPy पर यौन सामग्री या यौन अनुरोधों की अनुमति नहीं है।"},
	"harassment": {"Be respectful: no harassment or hate",
		"Insults, hate or repeated unwanted contact aren't allowed on ShyPy.",
		"ShyPy पर अपमान, नफ़रत या बार-बार अनचाहा संपर्क करने की अनुमति नहीं है।"},
	"threat": {"No threats or danger",
		"Threatening someone or putting them in danger isn't allowed on ShyPy.",
		"ShyPy पर किसी को धमकाने या ख़तरे में डालने की अनुमति नहीं है।"},
	"self_harm": {"No content that encourages self-harm",
		"Content that encourages or glorifies self-harm isn't allowed. If you're struggling, support is available.",
		"आत्म-हानि को बढ़ावा देने वाली सामग्री की अनुमति नहीं है। अगर आप परेशान हैं, तो मदद उपलब्ध है।"},
	"scam": {"No scams or spam",
		"Asking for money or gifts, advertising, or sending the same message again and again isn't allowed.",
		"पैसे या उपहार माँगना, विज्ञापन करना या एक ही संदेश बार-बार भेजना मना है।"},
	"personal_data": {"Keep personal details private",
		"Sharing phone numbers, addresses, social handles or other personal details isn't allowed here.",
		"यहाँ फ़ोन नंबर, पता, सोशल हैंडल या अन्य निजी जानकारी साझा करने की अनुमति नहीं है।"},
	"impersonation": {"Be yourself: no impersonation",
		"Pretending to be another person or using someone else's photos isn't allowed.",
		"किसी और व्यक्ति होने का दिखावा करना या किसी और की तस्वीरें इस्तेमाल करना मना है।"},
	"other": {"Community rules",
		"This went against the ShyPy community rules.",
		"यह ShyPy के समुदाय नियमों के ख़िलाफ़ था।"},
}

// noticeText is the Activity/push line for each level, by language.
var noticeText = map[string][2]string{
	"warning":    {"You've received a warning. Tap to see what happened.", "आपको एक चेतावनी मिली है। क्या हुआ, यह देखने के लिए टैप करें।"},
	"limit":      {"Some features are limited on your account. Tap to see why.", "आपके खाते की कुछ सुविधाएँ सीमित कर दी गई हैं। कारण देखने के लिए टैप करें।"},
	"suspension": {"Your account is suspended. Tap to see why and what you can do.", "आपका खाता निलंबित है। कारण और आगे के विकल्प देखने के लिए टैप करें।"},
	"ban":        {"Your account is banned. Tap to see why and how to appeal.", "आपका खाता प्रतिबंधित है। कारण और अपील का तरीका देखने के लिए टैप करें।"},
}

func pick(lang string, pair [2]string) string {
	if lang == "hi" {
		return pair[1]
	}
	return pair[0]
}
