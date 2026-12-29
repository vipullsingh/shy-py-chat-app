package talk

// The launch game cards (PRD C6), in English and Hindi. Every card is written by
// ShyPy: friendly, safe for strangers, and never sexual or about personal
// contact details. TestGameCardsHaveHindi fails when a card has no Hindi text.

type deckCard struct {
	text, textHi       string
	options, optionsHi []string
}

// pair is one text in English, then Hindi.
type pair = [2]string

func cards(list ...pair) []deckCard {
	out := make([]deckCard, len(list))
	for i, t := range list {
		out[i] = deckCard{text: t[0], textHi: t[1]}
	}
	return out
}

// rather builds "Would you rather" cards from {first, second, first in Hindi, second in Hindi}.
func rather(list ...[4]string) []deckCard {
	out := make([]deckCard, len(list))
	for i, p := range list {
		out[i] = deckCard{
			text: "Would you rather…", textHi: "आप क्या चुनेंगे…",
			options: []string{p[0], p[1]}, optionsHi: []string{p[2], p[3]},
		}
	}
	return out
}

// truths builds "Two truths and a lie" cards from {theme, theme in Hindi}.
func truths(list ...pair) []deckCard {
	out := make([]deckCard, len(list))
	for i, t := range list {
		out[i] = deckCard{
			text:   "Two truths and a lie about " + t[0] + ".",
			textHi: t[1] + " के बारे में दो सच और एक झूठ बताइए।",
		}
	}
	return out
}

// guess builds "Guess the word" cards from {thing, ending, thing in Hindi}.
func guess(list ...[3]string) []deckCard {
	out := make([]deckCard, len(list))
	for i, t := range list {
		out[i] = deckCard{
			text:   "Think of " + t[0] + ". Describe " + t[1] + ".",
			textHi: t[2] + " सोचिए। नाम लिए बिना उसके बारे में बताइए।",
		}
	}
	return out
}

const (
	itsName = "it without saying its name"
)

var decks = map[string][]deckCard{
	// Question cards: take turns answering.
	"questions": cards(
		pair{"What is a small thing that made you smile this week?", "इस हफ़्ते किस छोटी-सी बात ने आपको मुस्कुराने पर मजबूर किया?"},
		pair{"Which food from your childhood do you still crave?", "बचपन का कौन-सा खाना आपको आज भी याद आता है?"},
		pair{"If you could wake up in any Indian city tomorrow, which one and why?", "अगर कल सुबह आप भारत के किसी भी शहर में जाग सकें, तो कौन-सा शहर और क्यों?"},
		pair{"What song do you play on repeat these days?", "आजकल आप कौन-सा गाना बार-बार सुन रहे हैं?"},
		pair{"What is the best advice anyone has given you?", "आपको अब तक मिली सबसे अच्छी सलाह क्या है?"},
		pair{"Which festival do you look forward to the most?", "आपको किस त्योहार का सबसे ज़्यादा इंतज़ार रहता है?"},
		pair{"Tea or coffee — and how exactly do you take it?", "चाय या कॉफ़ी — और आप उसे ठीक कैसे पीते हैं?"},
		pair{"What is a skill you would love to learn this year?", "इस साल आप कौन-सा हुनर सीखना चाहेंगे?"},
		pair{"Which film can you watch again and again?", "कौन-सी फ़िल्म आप बार-बार देख सकते हैं?"},
		pair{"What did you want to be when you were ten?", "दस साल की उम्र में आप क्या बनना चाहते थे?"},
		pair{"What is your favourite way to spend a rainy day?", "बारिश का दिन बिताने का आपका पसंदीदा तरीका क्या है?"},
		pair{"Who is the funniest person you know, and what makes them funny?", "आपकी जान-पहचान में सबसे मज़ेदार इंसान कौन है, और वे मज़ेदार क्यों लगते हैं?"},
		pair{"What is one thing most people get wrong about your home town?", "आपके शहर के बारे में ज़्यादातर लोग कौन-सी बात ग़लत समझते हैं?"},
		pair{"Which language would you love to speak fluently?", "आप कौन-सी भाषा अच्छी तरह बोलना चाहेंगे?"},
		pair{"What is the kindest thing a stranger has done for you?", "किसी अनजान इंसान ने आपके लिए सबसे अच्छा काम क्या किया है?"},
		pair{"Mountains or beaches? Tell me about your best trip.", "पहाड़ या समुद्र तट? अपनी सबसे अच्छी यात्रा के बारे में बताइए।"},
		pair{"What is a habit you are proud of?", "अपनी किस आदत पर आपको गर्व है?"},
		pair{"Which street food would you defend in any argument?", "किस स्ट्रीट फ़ूड के लिए आप किसी से भी बहस कर लेंगे?"},
		pair{"What was the last thing you learned that surprised you?", "हाल में आपने ऐसा क्या सीखा जिसने आपको चौंका दिया?"},
		pair{"If you had a free day with no phone, what would you do?", "अगर एक पूरा दिन बिना फ़ोन के ख़ाली मिले, तो आप क्या करेंगे?"},
		pair{"Which teacher do you still remember, and why?", "कौन-से शिक्षक आपको आज भी याद हैं, और क्यों?"},
		pair{"What is your comfort show or comfort film?", "कौन-सा शो या फ़िल्म देखकर आपको सुकून मिलता है?"},
		pair{"What is something you are looking forward to this month?", "इस महीने आपको किस बात का इंतज़ार है?"},
		pair{"Which cricket match or sports moment will you never forget?", "कौन-सा क्रिकेट मैच या खेल का पल आप कभी नहीं भूलेंगे?"},
	),
	// Two truths and a lie: say three things on the theme; the other person finds the lie.
	"truths": truths(
		pair{"your school days", "अपने स्कूल के दिनों"},
		pair{"food you have eaten", "अपने खाए हुए खाने"},
		pair{"places you have travelled to", "उन जगहों जहाँ आप घूमे हैं"},
		pair{"your hidden talents", "अपने छिपे हुए हुनर"},
		pair{"your family traditions", "अपने परिवार की परंपराओं"},
		pair{"your first job or first day at college", "अपनी पहली नौकरी या कॉलेज के पहले दिन"},
		pair{"animals you have met", "उन जानवरों जिनसे आप मिले हैं"},
		pair{"films you have watched", "अपनी देखी हुई फ़िल्मों"},
		pair{"things you are scared of", "उन चीज़ों जिनसे आपको डर लगता है"},
		pair{"your childhood games", "अपने बचपन के खेलों"},
		pair{"festivals you have celebrated", "अपने मनाए हुए त्योहारों"},
		pair{"things you can cook", "उन चीज़ों जो आप पका सकते हैं"},
		pair{"sports you have played", "अपने खेले हुए खेलों"},
		pair{"your morning routine", "अपनी सुबह की दिनचर्या"},
		pair{"languages you know a few words of", "उन भाषाओं जिनके कुछ शब्द आप जानते हैं"},
		pair{"famous places you have seen", "अपनी देखी हुई मशहूर जगहों"},
		pair{"your worst haircut or fashion choice", "अपने सबसे ख़राब हेयरकट या पहनावे"},
		pair{"music you love", "अपने पसंदीदा संगीत"},
		pair{"things you collected as a child", "उन चीज़ों जो आप बचपन में जमा करते थे"},
		pair{"a train or bus journey", "किसी ट्रेन या बस के सफ़र"},
		pair{"your favourite season", "अपने पसंदीदा मौसम"},
		pair{"prizes or competitions you took part in", "उन इनामों या प्रतियोगिताओं जिनमें आपने हिस्सा लिया"},
	),
	// Would you rather: pick one and say why.
	"rather": rather(
		[4]string{"Only eat sweet food for a year", "Only eat spicy food for a year", "साल भर सिर्फ़ मीठा खाना", "साल भर सिर्फ़ तीखा खाना"},
		[4]string{"Live in the mountains", "Live by the sea", "पहाड़ों में रहना", "समुद्र के किनारे रहना"},
		[4]string{"Be able to fly", "Be able to become invisible", "उड़ पाना", "ग़ायब हो पाना"},
		[4]string{"Always be ten minutes late", "Always be twenty minutes early", "हमेशा दस मिनट देर से पहुँचना", "हमेशा बीस मिनट पहले पहुँचना"},
		[4]string{"Give up films", "Give up music", "फ़िल्में छोड़ देना", "संगीत छोड़ देना"},
		[4]string{"Travel a hundred years into the past", "Travel a hundred years into the future", "सौ साल पीछे जाना", "सौ साल आगे जाना"},
		[4]string{"Speak every language", "Play every instrument", "हर भाषा बोल पाना", "हर वाद्य बजा पाना"},
		[4]string{"Have chai with your favourite actor", "Have dinner with your favourite cricketer", "अपने पसंदीदा अभिनेता के साथ चाय पीना", "अपने पसंदीदा क्रिकेटर के साथ खाना खाना"},
		[4]string{"Never use a phone again", "Never watch a screen bigger than a phone again", "फिर कभी फ़ोन न चलाना", "फिर कभी फ़ोन से बड़ी स्क्रीन न देखना"},
		[4]string{"Have summer all year", "Have monsoon all year", "पूरे साल गर्मी", "पूरे साल बारिश"},
		[4]string{"Be famous for singing", "Be famous for cooking", "गाने के लिए मशहूर होना", "खाना बनाने के लिए मशहूर होना"},
		[4]string{"Explore space", "Explore the deep ocean", "अंतरिक्ष की सैर करना", "गहरे समुद्र की सैर करना"},
		[4]string{"Read minds for one day", "See the future for one day", "एक दिन के लिए मन पढ़ पाना", "एक दिन के लिए भविष्य देख पाना"},
		[4]string{"Live without mangoes", "Live without chocolate", "आम के बिना रहना", "चॉकलेट के बिना रहना"},
		[4]string{"Take a long train journey", "Take a short flight", "ट्रेन का लंबा सफ़र करना", "छोटी-सी उड़ान लेना"},
		[4]string{"Have a personal chef", "Have a personal driver", "अपना निजी रसोइया होना", "अपना निजी ड्राइवर होना"},
		[4]string{"Be the funniest person in the room", "Be the smartest person in the room", "कमरे में सबसे मज़ेदार इंसान होना", "कमरे में सबसे समझदार इंसान होना"},
		[4]string{"Wake up at 5 every day", "Sleep at 3 every night", "रोज़ सुबह 5 बजे उठना", "रोज़ रात 3 बजे सोना"},
		[4]string{"Talk to animals", "Understand every baby", "जानवरों से बात कर पाना", "हर बच्चे की बात समझ पाना"},
		[4]string{"Win a quiz show", "Win a dance show", "क्विज़ शो जीतना", "डांस शो जीतना"},
		[4]string{"Always have to sing instead of speak", "Always have to dance when you walk", "बोलने की जगह हमेशा गाना", "चलते समय हमेशा नाचना"},
		[4]string{"Relive your best holiday", "Go on a brand new one", "अपनी सबसे अच्छी छुट्टी दोबारा जीना", "बिलकुल नई छुट्टी पर जाना"},
	),
	// Guess the word: the person whose turn it is thinks of something and describes it
	// without naming it; the other person guesses.
	"guess": guess(
		[3]string{"a festival", itsName, "कोई त्योहार"},
		[3]string{"a street food", itsName, "कोई स्ट्रीट फ़ूड"},
		[3]string{"an Indian city", itsName, "भारत का कोई शहर"},
		[3]string{"a famous film", "it without saying the title", "कोई मशहूर फ़िल्म"},
		[3]string{"an animal", itsName, "कोई जानवर"},
		[3]string{"a sport", itsName, "कोई खेल"},
		[3]string{"a fruit", itsName, "कोई फल"},
		[3]string{"a musical instrument", itsName, "कोई वाद्य"},
		[3]string{"a job", "it without saying what it is called", "कोई पेशा"},
		[3]string{"a famous monument", itsName, "कोई मशहूर स्मारक"},
		[3]string{"something in a kitchen", itsName, "रसोई की कोई चीज़"},
		[3]string{"a sweet dish", itsName, "कोई मिठाई"},
		[3]string{"a season", itsName, "कोई मौसम"},
		[3]string{"a vehicle", itsName, "कोई गाड़ी"},
		[3]string{"a cartoon or story character", "them without saying the name", "कार्टून या कहानी का कोई किरदार"},
		[3]string{"a song everyone knows", "it without singing or naming it", "कोई गाना जो सबको पता हो"},
		[3]string{"a spice", itsName, "कोई मसाला"},
		[3]string{"a game children play", itsName, "बच्चों का कोई खेल"},
		[3]string{"something you take on a trip", itsName, "सफ़र में साथ ले जाने वाली कोई चीज़"},
		[3]string{"a river or a sea", itsName, "कोई नदी या समुद्र"},
		[3]string{"a school subject", itsName, "स्कूल का कोई विषय"},
		[3]string{"a colour", "things of that colour until it is guessed", "कोई रंग"},
	),
}
