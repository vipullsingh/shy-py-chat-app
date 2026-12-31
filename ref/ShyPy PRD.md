# ShyPy PRD

Dec 26, 2026 · @Vipul Tezminds

## 1. Product overview

ShyPy is a voice-first social app where adults meet by topic. A user posts what they want to talk about, others ask to talk, and a call starts only when both people agree. Clubs, private chats, gifts and a paid plan build on that loop.

### Problem

People who want a real conversation have few good places to start one. Dating apps lead with photos, social feeds are passive, and random chat apps drop users into calls they did not choose.

### Target users

| User | What they want | Main screens |
| --- | --- | --- |
| Lonely or bored at night | Someone to talk to within minutes | Feed, Carousel, Call |
| Shy person | Talk without showing their face or phone number | Topic comments, Voice call |
| Language learner | Practise spoken English or an Indian language | Feed filters, Carousel, Clubs |
| Community host | Run a group around an interest | Clubs, Live room |
| Regular | Keep up with people they liked | Faves, Chats |

### Launch market: India

ShyPy launches in India first, on Android and iOS. These choices apply to every screen.

| Area | India release |
| --- | --- |
| App languages | English and Hindi (proposed) |
| Languages people can speak and filter by | English, Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia, Urdu and Assamese |
| Location | Where a screen lists country or a flag, show the user’s state instead. Sharing it is optional and off by default |
| Sign-in | Mobile number with SMS code comes first, with +91 preselected |
| Phones and networks | Test on low-cost Android phones and weak 4G. “Use less data” turns on by itself on slow connections |
| Prices | Rupees with GST included, paid through each store’s own payment methods |
| Hosting | Servers and media relays in an Indian cloud region |
| Moderation and support | English and Hindi speakers on every shift |

### Goals for the first 90 days after launch

These targets are proposals to confirm before build.

| Goal | Metric | Target |
| --- | --- | --- |
| New users reach a real conversation | Finish a call of 3+ minutes within 24 hours of sign-up | 35% |
| Topics get answered | Topics with a call request or comment within 5 minutes | 60% |
| People come back | Day-7 retention | 20% |
| Conversations feel good | Calls rated 4 or 5 stars | 80% |
| The community is safe | High-severity reports actioned within 1 hour | 95% |

### Not in scope

- Random pairing without choice. Every call needs a request and an acceptance.
- Users under 18.
- A web or desktop client.
- Cash payouts to users or club hosts.
- Third-party ads.

## 2. App structure and global rules

The app has five tabs and 47 screens. Each screen has an ID that design, tickets and analytics should reuse.

### Screen inventory

| Area | Screens |
| --- | --- |
| Onboarding | O1 Splash · O2 Welcome · O3 Sign-in code · O4 Age check · O5 Community rules · O6 Create profile · O7 Languages and interests · O8 Permissions |
| Home | H1 Live Feed · H2 Filters · H3 New topic · H4 Topic detail · H5 Promote topic · H6 Search |
| Carousel | H7 Carousel |
| Calls | C1 Talk request · C2 Incoming requests · C3 Connecting · C4 Voice call · C5 Video call · C6 Voice games · C7 Rate call · C8 Call history |
| Clubs | K1 Clubs home · K2 Club page · K3 Create club · K4 Live room · K5 Members and roles · K6 Club settings and reports |
| Chats | M1 Chat list · M2 Conversation · M3 Activity |
| Profile | P1 My profile · P2 Other profile · P3 Edit profile · P4 Faves · P5 Visitors · P6 Settings · P7 Privacy · P8 Notifications · P9 Account |
| Money | S1 ShyPy Plus · S2 Coin store · S3 Gift picker |
| Safety | R1 Report · R2 Block · R3 Restriction and appeal |

### Tab bar

| Tab | Opens | Badge |
| --- | --- | --- |
| Home | H1 Live Feed | Dot when new topics are waiting |
| Carousel | H7 Carousel | None |
| Clubs | K1 Clubs home | Dot when a joined club is live |
| Chats | M1 Chat list | Count of unread chats and requests |
| Profile | P1 My profile | Dot for new visitors or gifts |

### Rules on every screen

- **Loading:** show skeleton placeholders, not a full-screen spinner. Show a retry state after 10 seconds.
- **Offline:** show a banner reading “No connection”. Cached content stays readable, and actions that need the network are disabled.
- **Empty:** explain why the screen is empty and offer one next action.
- **Active call:** a mini call bar sits above the tab bar on every screen. Tapping it returns to the call.
- **Report and Block:** two separate, clearly labelled actions wherever another user’s content appears.
- **Blocked users:** neither person can see, message, call or find the other. In a shared club each sees the other’s messages hidden.
- **Limits and prices:** every number in this document is a remote-config default, so it can change without an app release.
- **Accessibility:** support screen readers, dynamic text up to 200%, 44 pt touch targets and AA contrast. Never use colour as the only signal.
- **Theme and language:** light and dark at launch. All text comes from string files, in English and Hindi. Layouts must fit longer Hindi text, and right-to-left for Urdu later.

## 3. Onboarding

A new user should reach the Live Feed in under 90 seconds. Progress is saved after each step, so closing the app resumes at the same place.

### O1. Splash

Shows the brand while the app decides where to send the user.

- **Layout:** ShyPy logo centred on a brand background.
- **Logic:** valid session → H1. Unfinished onboarding → the saved step. Banned account → R3. No session → O2.
- **States:** if the installed version is unsupported, show a blocking “Update ShyPy” dialog with a store button.
- **Rule:** stay on screen for 2 seconds at most, then show the offline state if the server has not answered.

### O2. Welcome and sign-in

Explains the promise and starts sign-in.

- **Layout:** three swipeable panels (“Pick a topic”, “Talk only when you both agree”, “Leave any time”). Below them are the sign-in buttons and links to the Terms and Privacy Policy.
- **Actions:** Continue with phone (main button), Continue with Google, Continue with Apple (iOS), Continue with email. An English / हिन्दी switch sits at the top.
- **Logic:** an existing account goes to H1. A new account goes to O4. Phone and email go through O3 first.
- **States:** cancelled sign-in returns here without an error. A failed sign-in shows “Couldn’t sign you in. Try again.”
- **Rule:** phone and email are never shown to other users.

### O3. Sign-in code

Confirms the phone number or email.

- **Layout:** country code and number field, or email field. Then a six-digit code input, a resend timer and “Change number”.
- **Actions:** the code submits by itself on the sixth digit. Autofill is supported, and +91 is preselected.
- **States:** wrong code, expired code, too many attempts, unsupported country.
- **Rules:** codes last 10 minutes. Resend unlocks after 30 seconds. Five wrong attempts lock the number for 30 minutes.

### O4. Age check

Keeps under-18s out.

- **Layout:** date-of-birth picker with no default date, a line explaining why it is asked, and a Continue button.
- **Logic:** 18 or over → O5. Under 18 → a closed screen reading “ShyPy is for adults”, with no way back to change the date.
- **Rules:** use the platform’s age signal where one is available. Ask for extra verification when the signal and the entered date disagree, or when a user is reported as underage. The birth date locks after this step, and only support can change it.
- **Privacy:** profiles can show age in years, never the birth date.

### O5. Community rules

Gets agreement before the user can post anything.

- **Layout:** five short rules: be kind, no sexual content, no hate, no sharing personal data, no recording. A link opens the full guidelines. A checkbox sits above the Continue button.
- **Rules:** this step cannot be skipped. Store the version accepted and the time. Show the privacy notice separately from these rules, in English or Hindi, listing the data collected and why, and ask for consent there. Show it again when the rules change materially.

### O6. Create profile

Creates the public identity.

- **Layout:** avatar picker (photo, camera or a set of ShyPy illustrations), nickname field and gender choice.
- **Validation:** nickname of 2–20 characters. No links, phone numbers or banned words. Nicknames need not be unique, but each user has a unique ID.
- **Gender:** woman, man, non-binary or prefer not to say. It is hidden on the profile by default.
- **States:** photos show “In review” to their owner until the automated check passes. A rejected photo falls back to an illustration, and the reason is shown.
- **Rule:** a real name and a face photo are never required.

### O7. Languages and interests

Makes the first feed relevant.

- **Layout:** languages with a level (learning, good, fluent), optional home state, and interest chips in groups.
- **Validation:** at least one language and three interests, up to 15 interests.
- **Actions:** search languages and interests, Continue, Skip interests.
- **Rule:** skipping interests is allowed, and the feed then ranks by language and recency.

### O8. Permissions

Explains each permission before the system prompt appears.

- **Layout:** one card for notifications (“Know when someone wants to talk”) and one for the microphone (“Needed for calls”).
- **Actions:** Allow or Not now on each card, then “Start talking” → H1.
- **Rules:** never request camera, photos or location here. Ask for those at first use. If the microphone was declined, the first call attempt explains how to turn it on in system settings.
- **First visit to H1:** show one coach mark on the New topic button.

## 4. Home and Carousel

Topics are the core content. A topic is a short text post that says what someone wants to talk about, and it carries both public comments and call requests.

### H1. Live Feed

The default screen, listing topics from people across India.

- **Layout:** top bar with logo, Search, Filters and coin balance. Below it are the segments For you, New and Faves. Topic cards fill the rest, with a floating New topic button at bottom right.
- **Topic card:** avatar with online dot, nickname, rating, state (if shared), language, topic text (up to 5 lines), time, comment count, like count and a Talk button. Promoted topics use a coloured background and a “Promoted” label. Plus members show a badge.
- **Actions:** tap the card → H4. Tap the avatar → P2. Talk → C1. Long press or the ⋯ menu → Hide, Share, Report, Block. Pull down to refresh.
- **States:** when new topics arrive they appear by themselves while the reader is at the top of the list; once the reader has scrolled down, show a “12 new topics” pill rather than moving the list. Empty Faves reads “Add people to Faves to see their topics here”. Empty results offer “Clear filters”.
- **Ranking (For you):** shared language first, then author available now, shared interests, recency and author rating. Reported or restricted authors rank lower.
- **Rules:** load 20 cards at a time. Hide the Talk button when the author has turned calls off for that topic. A topic leaves the feed 24 hours after posting.

### H2. Filters

A bottom sheet that narrows the Live Feed.

- **Layout:** language, state, topic category, “Available to talk now” toggle, and age range. Reset and Apply buttons sit at the bottom.
- **Rules:** filters persist between sessions, and the filter icon shows a dot when any are active. Language and category are free. State and age range need ShyPy Plus.
- **State:** Apply shows a live result count, such as “Show 48 topics”.

### H3. New topic

Where a user posts what they want to talk about.

- **Layout:** text field with a rotating example, character counter, starter prompts (Get advice, Practise a language, Just chat, Tell me a story, Wake me up), language, category, “Allow calls” toggle (on), and audience.
- **Audience:** everyone, Faves only, or a club the user belongs to.
- **Actions:** Post, Promote (→ H5), Close (offers to save a draft).
- **Validation:** 5–280 characters. Block links, phone numbers, emails and social handles. Text goes through the automated safety check before posting.
- **States:** posting, posted (opens H4), held for review (“We’re checking your topic”), rejected with a reason and an edit option.
- **Rules:** one active topic with calls at a time. Posting a new one closes requests on the old one. Free users can post 5 topics a day.
- **Wake me up:** adds a time picker. At that time the topic is shown to available users, and the first accepted talker calls the author.

### H4. Topic detail

The topic and its public discussion.

- **Layout:** full topic at the top, a Talk button, then comments with one level of replies. A comment field is fixed at the bottom.
- **Visitor actions:** Talk → C1, like, comment, reply, send a gift (→ S3), share, report, block.
- **Author actions:** see incoming requests (→ C2), turn calls on or off, turn comments off, promote, remove a comment, delete the topic.
- **States:** no comments (“Be the first to reply”), comments off, topic closed, topic deleted (“This topic is no longer available”).
- **Rules:** comments are 1–500 characters. New comments appear live. A deleted parent keeps its replies under “Comment removed”. Closed topics stay readable on the author’s profile.

### H5. Promote topic

Lets a user spend coins to get a topic seen by more people.

- **Layout:** live preview of the promoted card, a row of card designs, duration options, coin cost and current balance.
- **Actions:** choose a design and duration, then Promote. If the balance is too low, the button becomes “Get coins” → S2.
- **Defaults:** 1 hour for 50 coins, 3 hours for 120 coins, 12 hours for 300 coins.
- **Rules:** show the cost before confirming. A promoted topic takes at most 1 in 8 feed positions. If moderators remove the topic for a rule violation, coins are not returned. If ShyPy fails to deliver the promotion, coins return automatically.

### H6. Search

Finds topics, people and clubs.

- **Layout:** search field with keyboard open, recent searches, trending topics, then results in three tabs: Topics, People, Clubs.
- **Rules:** start after 2 characters with a 300 ms delay. Leave out blocked users, restricted accounts and people who turned off “Appear in search”.
- **States:** no results offers “Post this as a topic” with the query filled in.

### H7. Carousel

A swipeable stack of people who are available to talk right now.

- **Layout:** one large card at a time with photo, nickname, age, rating, state (if shared), languages with level, shared interests and current topic. Below it are Skip, Undo and Let’s talk buttons. An “Available to talk” switch sits at the top.
- **Actions:** swipe left or Skip → next card. Swipe right or Let’s talk → sends a request (C1). Undo → brings back the last skipped card. Tap the card → P2.
- **Who appears:** users with the switch on who were active in the last 5 minutes, share a language, are not blocked and are not already in a call.
- **Rules:** users must turn on their own switch to use the Carousel. It turns off after 30 minutes without activity. Skipped people do not return for 24 hours.
- **Free limits:** 50 cards and 10 requests a day. Undo and unlimited use need ShyPy Plus.
- **States:** nobody left (“You’ve seen everyone for now”, with options to widen filters or post a topic), limit reached (shows reset time and the S1 offer), switch off (explains what turning it on does).
- **Accessibility:** every swipe has a matching button.

## 5. Calls

A call needs two choices: one person asks and the other accepts. Calls run over the internet inside the app, and phone numbers are never shared.

![Diagram: No call starts until both people agree (call flow · 8 steps, 1 decision)](images/chart-5817da284ede2c4d.png)

+ Find someone · H1, H4, H7, P2
+ Send talk request · C1, lasts 2 minutes
+ Other person sees it · C2
+ Do they accept? (highlighted)
+ Request closes · No reason is shown
+ Connecting · C3
+ Voice call · C4, with C5 and C6
+ Rate and stay in touch · C7
+ Find someone → Send talk request
+ Send talk request → Other person sees it
+ Other person sees it → Do they accept?
+ Do they accept? → Request closes: no reply or skip
+ Request closes → Find someone: try again
+ Do they accept? → Connecting: yes
+ Connecting → Voice call
+ Voice call → Rate and stay in touch

### C1. Talk request

A bottom sheet for asking someone to talk.

- **Layout:** the other person’s avatar, nickname, rating and topic, an optional note (up to 100 characters) with quick phrases, and a “Let’s talk” button.
- **After sending:** the sheet becomes a small waiting bar with a countdown and Cancel. The user can keep browsing.
- **States:** waiting, accepted (→ C3), declined (“Not available right now”), expired, person now in another call, requests turned off, daily limit reached.
- **Rules:** a request lasts 2 minutes. A user can have 3 requests waiting at once. After a decline or no answer, the same person can be asked again in 1 hour. The first acceptance cancels the other requests. The reason for a decline is never shown.
- **Free limit:** 20 requests a day across the Feed and Carousel. ShyPy Plus removes it, but the waiting and repeat rules still apply.

### C2. Incoming requests

Where a user picks who to talk to.

- **Layout:** a tray that slides up over any screen, with one card per request. Each card shows avatar, nickname, rating, state (if shared), languages, note and time left, plus Accept, Skip and ⋯ buttons.
- **Actions:** Accept → C3. Skip removes the card. Tap the avatar → P2 with the timer still running. ⋯ → Report, Block.
- **States:** collapsed bar (“3 people want to talk”), empty (tray hidden), requester cancelled (card fades out).
- **Rules:** newest requests go on top, with Faves pinned first. If the app is in the background, send a push notification for the first request and group the rest. Accepting one request tells the others the user is busy.

### C3. Connecting

A short bridge while both sides join.

- **Layout:** both avatars, the topic, “Connecting…” and Cancel.
- **Logic:** check microphone permission, then the network, then join.
- **States:** microphone blocked (link to system settings), other person left, failed after 15 seconds with Try again and Close.
- **Rule:** on iOS and Android, calls between Faves use the system incoming-call screen. Calls with new people start from C2 and never ring the phone. The one exception is a Wake me up call the user scheduled.

### C4. Voice call

The main one-to-one call screen.

- **Layout:** the other person’s avatar with a speaking ring, nickname, rating, call timer and topic. Controls are Mute, Speaker, Video, Games, Gift, Chat and End. Report sits at the top right.
- **Actions:** Minimise → mini call bar. Video → C5. Games → C6. Gift → S3. Add to Faves. End → C7. Chat opens a text panel that disappears after the call unless both people become chat contacts.
- **States:** connected, weak connection (yours or theirs), reconnecting, muted, on hold for a phone call, ended by the other person, ended by moderators.
- **Rules:** noise suppression is on by default. Switching between Wi-Fi and mobile data must not drop the call. Reconnect for up to 20 seconds, then end. Audio continues with the screen locked. ShyPy does not record calls.
- **Safety:** Report and leave ends the call at once and opens R1. In the first call with a new person, show a short tip about not sharing personal details.

### C5. Video call

Turns a voice call into video when both people agree.

- **Preview:** the user sees their own camera, with filters and masks, before anything is sent.
- **Consent:** the other person sees “Priya wants to turn on video” with Accept and Stay on voice. A refusal keeps the voice call going.
- **Layout:** the other person full screen, own video in a movable tile. Controls are Camera on/off, Flip, Filters, Mute and End.
- **Rules:** video can start in a voice call of at least 2 minutes, or from a private chat between existing contacts. Hide video in the app switcher and block screenshots where the system allows it. Drop to voice when the network is too slow.
- **States:** camera permission blocked, other camera off, video paused for weak network.

### C6. Voice games

Icebreakers for people who do not know what to say.

- **Layout:** a sheet over the call with game tiles and short rules. During a game, a shared card shows the current prompt and whose turn it is.
- **Launch games:** Question cards (take turns answering), Two truths and a lie, Would you rather, and Guess the word.
- **Actions:** invite, accept or decline, next card, skip card, end game.
- **Rules:** both people see the same card within 1 second. Leaving a game does not end the call. Card text is written and reviewed by ShyPy, with no sexual content.

### C7. Rate call

Collects feedback that feeds profile ratings.

- **Layout:** the person’s avatar, call length, five stars and optional compliment tags (Great listener, Funny, Kind, Helped my language). Below are Add to Faves, Send message request, Send gift and Report.
- **Logic:** 1 or 2 stars asks “What went wrong?”, with a route to R1. Close skips the rating.
- **Rules:** only calls over 60 seconds can be rated. The other person never sees who gave which rating. A profile shows a rating after 5 ratings, averaged over the last 100. Ratings from people who often rate everyone 1 star, or from coordinated groups, count for less.

### C8. Call history

Lists past calls so people can find each other again.

- **Layout:** rows with avatar, nickname, date, length and topic, plus a Fave icon and a message icon.
- **Actions:** tap a row → P2. Swipe to delete. Report from ⋯ for up to 30 days.
- **Rules:** keep the last 100 calls. Blocked or deleted accounts show as “Unavailable user”.

## 6. Clubs

Clubs are interest groups with a shared text chat, their own topics and live audio rooms.

### K1. Clubs home

Helps users find a club and return to the ones they joined.

- **Layout:** a “Live now” row of clubs with open rooms, My clubs, then Discover with categories (languages, music, gaming, advice, tech, lifestyle and more). Search and Create sit at the top.
- **Club card:** cover image, name, one-line description, language, member count, live badge with listener count, and Join or Open.
- **Actions:** tap → K2. Create → K3. Long press a joined club → Mute, Leave, Report.
- **States:** no joined clubs (shows three suggestions based on interests), club full, request sent.
- **Ranking:** language, then live activity, interests and recent moderation record.

### K2. Club page

The home of one club.

- **Layout:** compact header with cover, name, member count and live banner. Below it are two tabs, Chat and Topics, and an About sheet with description, rules, language and leaders.
- **Visitor actions:** Join (or Request to join), listen to the live room, Share, Report.
- **Member actions:** send text, photos, voice messages up to 2 minutes, stickers and gifts. Reply, react, mention, post a club topic, start a room (if allowed), mute, leave.
- **States:** visitor to a public club (last 20 messages, read only), private club (About only), banned from club, club removed.
- **Rules:** messages from blocked people are hidden. Slow mode allows one message per 5 to 60 seconds, set by the leader. Club messages do not play sounds by default.

### K3. Create club

A three-step form.

1. **Basics:** name (3–40 characters), description (up to 300), cover image, language and category.
2. **Access:** public, request to join, or private by invite. Set who can start rooms: all members, admins, or leader only.
3. **Rules:** choose from preset rules and add up to five custom ones, then Create.

- **Rules:** the account must be 7 days old, with a rating of 4.0 or higher where one is shown and no active restriction. Free users can lead 1 club, and Plus members 5. Names and images pass the automated safety check.
- **States:** name rejected with a reason, limit reached, created (opens K2 with an “Invite your Faves” prompt).

### K4. Live room

A live group voice conversation inside a club.

- **Layout:** room title, speaker grid with speaking rings, listener list, live text chat and a bottom bar with Mute, Raise hand, React, Gift, Volume and Leave.
- **Capacity:** 10 speakers and 200 listeners at launch.
- **Listener actions:** raise hand, chat, react, send a gift, set the room volume down to zero, report, leave.
- **Speaker actions:** all of the above plus mute and “Move to listeners”.
- **Moderator actions:** accept or reject raised hands, invite a listener to speak, mute a speaker, move a speaker to listeners, remove someone from the room, give or remove moderator rights, end the room for everyone.
- **Ownership:** whoever starts the room is its first moderator. Rights never pass to a regular member by themselves. If the last moderator leaves without handing over, everyone sees a 2-minute countdown and the room then ends.
- **Closing by itself:** a room is active while at least one speaker is connected with the microphone on. After 1 hour with no microphone on, the room ends; every room ends 12 hours after it started, active or not, and the club can start a new one straight away. Everyone in the room sees a countdown for the last 5 minutes, and the ended screen says why. A person whose app has had no connection to the room's audio for 2 minutes is taken out of the room (not “removed”: they can join again).
- **States:** joining, listening, hand raised, invited to speak, speaking, muted by moderator, removed, room ending, room ended.
- **Rules:** listeners join muted. A person removed from a room cannot rejoin that room. ShyPy can keep a short rolling audio buffer for reported rooms only if legal approves it and users are told.

### K5. Members and roles

Shows who is in the club and what they may do.

- **Layout:** search, role filter and a list with avatar, nickname, role and online dot. Join requests appear at the top for admins.
- **Actions by role:** the ⋯ menu shows only what the viewer may do.

| Permission | Leader | Admin | Member |
| --- | --- | --- | --- |
| Chat and post topics | Yes | Yes | Yes |
| Start a room | Yes | If allowed | If allowed |
| End any room, pause new rooms | Yes | Yes | No |
| Approve join requests | Yes | Yes | No |
| Delete messages, mute or ban members | Yes | Yes | No |
| Remove room moderator rights | Yes | Yes | No |
| Add or remove admins | Yes | No | No |
| Edit club details and access | Yes | No | No |
| Transfer or delete the club | Yes | No | No |

- **Rules:** a club has 1 leader and up to 10 admins. If a leader is inactive for 60 days, offer leadership to the longest-serving admin.

### K6. Club settings and reports

Tools for running a club fairly.

- **Settings:** edit basics and access, who can start rooms, slow mode, pause new rooms, banned members, transfer leadership, delete club.
- **Reports queue:** each row shows the reported content, reason, number of reports and time. Actions are Dismiss, Delete content, Mute (1 hour, 1 day, 7 days) and Ban from club.
- **Rules:** reports also go to ShyPy’s moderators, so a club leader can never hide one. Sexual content, threats and child-safety reports skip the club queue. Every action is logged with who did it. Banned members get a reason and can appeal to ShyPy.
- **Delete club:** the leader types the club name to confirm. Members are told, and content is removed after 7 days.

## 7. Chats and activity

Private chat opens only after the other person accepts a request, the same rule that calls follow.

### M1. Chat list

All private conversations and pending requests.

- **Layout:** two tabs, Chats and Requests, with search and an Activity bell (→ M3) at the top. Each row shows avatar, online dot, nickname, last message, time and unread count.
- **Chat actions:** tap → M2. Swipe → Pin, Mute, Delete.
- **Request actions:** each request shows the sender’s profile and one message. Choose Accept, Decline or Report.
- **States:** no chats (“Talk to someone, then keep in touch here”), no requests, search with no results.
- **Rules:** pin up to 5 chats. Free users can send 5 message requests a day. Photos and voice messages cannot be part of a request. Senders are not told about a decline. Requests expire after 14 days.

### M2. Conversation

A one-to-one private chat.

- **Layout:** header with avatar, nickname, online status, Call and Video buttons. Messages are in bubbles with day separators. The input bar has text, photo, voice message, sticker and gift buttons.
- **Message actions:** reply, react, copy, delete for me, delete for everyone (within 1 hour), report.
- **Header menu:** View profile, Mute, Search, Clear chat, Block, Report.
- **States:** sending, sent, delivered, read, failed (tap to retry), other person typing, blocked, account unavailable.
- **Rules:** text up to 2,000 characters and voice up to 5 minutes. Photos are scanned before delivery. Photos from someone the user has never called are blurred until tapped. Links show a warning before opening. Read receipts can be turned off in P7.
- **Calling:** Call sends a normal ringing call for contacts who allow it. Otherwise it sends a talk request.

### M3. Activity

A single list of what happened around the user’s account.

- **Layout:** items grouped as Today, This week and Earlier.
- **Items:** comments and replies, likes (grouped), new Faves, gifts, club invites and role changes, live rooms in joined clubs, moderation notices.
- **Actions:** tapping an item opens its source. Mark all as read. Filter by type.
- **Rules:** keep 90 days. Moderation notices cannot be dismissed until opened.

## 8. Profile and settings

A profile shows who someone is through what they talk about and how past calls went. A nickname and rating stay with the account, so users build a lasting reputation without giving a real name.

### P1. My profile

The user’s own page and the way into settings.

- **Layout:** background, avatar, nickname, rating, call count, Faves count, bio, languages, interests and received gifts. Below are tabs for Topics and Clubs. Settings sits at top right.
- **Entry points:** Edit profile (P3), Faves (P4), Visitors (P5), Call history (C8), Coin balance (S2), ShyPy Plus (S1), Share profile.
- **States:** incomplete profile shows a checklist. Rating reads “New” until there are 5 ratings.

### P2. Other profile

Helps a user decide whether to talk to someone.

- **Layout:** the same content as P1, without private counts. It adds online status, shared interests, shared clubs and top compliment tags. A fixed bar holds Let’s talk, Message and Add to Faves.
- **Actions:** Let’s talk → C1. Message → opens the chat or sends a request. Gift → S3. ⋯ → Share, Remove from their Faves, Report, Block.
- **States:** busy in a call, not accepting requests, private profile, unavailable, blocked by you (shows Unblock only).
- **Rules:** opening a profile records a visit unless the viewer has turned on private browsing (Plus). Age shows only if the owner allows it. Never show an exact location.

### P3. Edit profile

Changes the public identity.

- **Fields:** avatar, up to 5 extra photos, nickname, bio (up to 300 characters), gender and its visibility, state and its visibility, languages, interests, gift wish list. Plus members also pick an avatar shape and background colour.
- **Rules:** nickname can change once every 14 days. Text and photos go through the safety check. Leaving with unsaved changes asks for confirmation.
- **States:** photo in review, photo rejected with a reason, save failed.

### P4. Faves

People the user wants to talk to again.

- **Layout:** two tabs, My Faves and Faved me. Rows show an online dot and an “Available to talk” label, with available people first.
- **Actions:** Let’s talk, Message, Remove. On Faved me, the user can remove themselves from someone’s list.
- **Rules:** faving someone notifies them. Removing does not. Limit of 500 Faves.

### P5. Visitors

Shows who looked at the user’s profile.

- **Layout:** list with avatar, nickname, visit time and visit count.
- **Free:** total number of visitors and blurred avatars, with an S1 offer. **Plus:** the full list for 30 days.
- **Rule:** private-browsing visits, blocked users and restricted accounts never appear or count.

### P6. Settings

A grouped list leading to every setting.

- **Groups:** Account (P9), Privacy (P7), Notifications (P8), Calls (noise suppression, use less data), App language, Theme, Blocked people, Archived and cleared chats, ShyPy Plus and purchases, Help centre, Contact us, Grievance Officer, My consents, Community rules, Terms, Privacy Policy, Log out, App version.
- **Blocked people:** list with Unblock. Unblocking does not restore Faves.
- **Rule:** Grievance Officer shows the officer’s name, contact details and a complaint form with a ticket number. My consents lists each consent and withdraws it in one tap. Contact us must always reach a published support address and form, even when the account is restricted.

### P7. Privacy

Controls who can see and reach the user.

| Setting | Options | Default |
| --- | --- | --- |
| Who can ask to talk | Everyone, Faves, no one | Everyone |
| Who can send message requests | Everyone, people I’ve called, no one | Everyone |
| Who can ring me directly | Faves, no one | No one |
| Limit my topics by state | Pick states to include or exclude | All states |
| Show online status | On, off | On |
| Show age | On, off | On |
| Show gender | On, off | Off |
| Show call count | On, off | On |
| Read receipts | On, off | On |
| Appear in search | On, off | On |
| Private browsing (Plus) | On, off | Off |

### P8. Notifications

Controls push notifications by type.

- **Switches:** talk requests, private messages, message requests, comments and replies, Faves posting a topic, Faves available, club rooms, club mentions, gifts, offers and tips.
- **Quiet hours:** start and end time in the user’s time zone. Only Wake me up calls ring during quiet hours.
- **Rules:** offers are off until the user opts in. Send at most 10 pushes a day, not counting requests and messages. Safety and account notices cannot be turned off.
- **State:** if system notifications are off, show a banner linking to system settings.

### P9. Account

Manages sign-in, data and deletion.

- **Actions:** view and change sign-in methods, see active devices and log them out, download my data, take a break, delete account.
- **Take a break:** hides the profile and stops notifications until the user signs in again.
- **Delete account:** explain what is removed, ask for an optional reason, warn that an active store subscription must be cancelled separately, sign in again, then confirm.
- **Rules:** deletion can be cancelled for 14 days, and personal data is then erased. Keep only what law or an open safety case requires, for the period set out in the Privacy Policy.

## 9. ShyPy Plus, coins and gifts

Talking stays free. Revenue comes from a subscription that removes limits and from coins spent on gifts and topic promotion.

### S1. ShyPy Plus

The subscription offer.

- **Layout:** benefit list, plan options (1, 3 and 12 months) with price per month, trial terms if any, a Subscribe button, Restore purchases, and links to the Terms and Privacy Policy.
- **Where it appears:** Profile, Settings and at the limit a user has just hit. Highlight the benefit that matches that limit.
- **States:** loading prices, purchase pending, success, cancelled, failed, already subscribed (shows plan, renewal date and Manage), payment problem with a grace period.
- **Rules:** show prices from the store in local currency. State the renewal price and terms before purchase. Always show a visible Close button. Never open the offer during a call or a safety flow.

| Feature | Free | ShyPy Plus |
| --- | --- | --- |
| Voice calls, clubs and accepted chats | Yes | Yes |
| Carousel cards a day | 50 | Unlimited |
| Talk requests a day | 20 (up to 10 in the Carousel) | Unlimited |
| Undo in the Carousel | No | Yes |
| State and age filters | No | Yes |
| Profile visitors | Count only | Full list, 30 days |
| Private browsing | No | Yes |
| Active clubs led | 1 | 5 |
| Avatar shapes, colours and Plus badge | No | Yes |
| Monthly coins | None | 100 |

**Proposed India prices, GST included.** Test these before launch.

| Item | Price |
| --- | --- |
| ShyPy Plus, 1 month | ₹149 |
| ShyPy Plus, 3 months | ₹349 |
| ShyPy Plus, 12 months | ₹999 |
| 100 coins | ₹89 |
| 300 coins | ₹229 |
| 1,000 coins | ₹649 |

### S2. Coin store

Where users buy coins.

- **Layout:** balance, three or four coin packs, a list of ways to spend, and transaction history.
- **States:** pending, success with updated balance, cancelled, failed, refunded.
- **Rules:** the server verifies every purchase before adding coins. Purchased coins never expire. They cannot be exchanged for cash or moved between users. If a store refund makes the balance negative, spending is paused until it is back above zero.
- **Spending limits:** let the user set a monthly limit, and show a confirmation for any spend over 500 coins.

### S3. Gift picker

Lets a user thank someone with a virtual gift.

- **Layout:** a sheet with the receiver’s name, gift categories, a grid of animated gifts with coin prices, their wish-list items first, an optional note (up to 80 characters), balance and Send.
- **Opens from:** call, live room, chat, topic and profile.
- **After sending:** the gift animates for both people, or for everyone in a live room, and appears on the receiver’s profile.
- **States:** balance too low (“Get coins” → S2), sent, failed (coins returned), receiver has gifts turned off.
- **Rules:** gifts have no cash value and cannot be resold. No random or mystery gifts. Receivers can hide or remove any gift. Pause gifts and alert moderators when spending toward one person looks like a scam.

## 10. Safety and moderation

Safety tools ship in the first release, because both app stores can remove the app without them.

### R1. Report

Lets a user flag a person or piece of content in under 15 seconds.

- **Can be reported:** profile, photo, topic, comment, message, call, club, live room and gift note.
- **Flow:** choose a reason → add optional details → Send → confirmation with “Block this person too”.
- **Reasons:** someone may be under 18, sexual content, harassment or hate, threat or danger, self-harm concern, scam or spam, sharing personal data, impersonation, something else.
- **Rules:** the reported person never learns who reported them. A chat report attaches the last 20 messages, and the screen says so. A self-harm report shows Indian support services, with numbers checked before each release. The reporter gets an update when the case closes.

### R2. Block

Ends all contact with one tap and a confirmation.

- **Layout:** dialog reading “Block Priya? You won’t see or hear from each other.”, with Block and Cancel, and an optional “Also report” checkbox.
- **Rules:** takes effect at once, including ending an active call and cancelling waiting requests. The blocked person is not told. Undo is available in Settings.

### R3. Restriction and appeal

Tells a user what happened, why and what they can do.

- **Layout:** the action taken, the rule broken, the content involved where it is safe to show, the end date, and buttons for Appeal, Community rules and Contact us.
- **Levels:** warning → feature limit (calls, posting or messages) for 1 to 30 days → suspension → permanent ban. Severe cases go straight to a ban.
- **Appeal:** one appeal per action, up to 1,000 characters, with a decision within 3 days from a different moderator. The reply gives a specific reason.
- **Rules:** a banned user can still delete the account, download data and manage a subscription.

### Moderation rules

- **Automated checks:** scan nicknames, bios, photos, topics, comments and public club messages before or as they are posted. Match images against known child-abuse material.
- **Priority:** child safety, threats, sexual content and impersonation within 1 hour. Harassment, hate and other unlawful content within 12 hours. Everything else within 48 hours. Coverage is 24/7. These targets sit inside the Indian legal limits below.
- **Unfair reporting:** the number of reports alone never triggers a ban. Weigh reports by the reporter’s accuracy, detect groups reporting together, and send unclear cases to a person.
- **Ban evasion:** use device and account signals to detect returning banned users.
- **Behaviour signals:** many short calls, high decline rates and repeated copy-paste messages reduce reach and trigger review.

### Moderator console (web)

Staff need a queue by priority, a case view with evidence and account history, actions with templated reasons, an appeals queue, club oversight, word-list management and a full audit log. Access is by role, and sensitive evidence is blurred until opened.

### Store requirements

| Requirement | Source | Where it is met |
| --- | --- | --- |
| Content filter, reporting with timely response, blocking and published contact details | [Apple guideline 1.2](https://developer.apple.com/app-store/review/guidelines/) | R1, R2, P6, automated checks |
| Must not be used primarily for random or anonymous chat | [Apple guideline 1.2](https://developer.apple.com/app-store/review/guidelines/) | Mutual choice, lasting profiles, ratings, clubs |
| Must not copy another app’s interface or brand | [Apple guideline 4.1](https://developer.apple.com/app-store/review/guidelines/) | Original ShyPy design, text and artwork |
| Digital goods use in-app purchase, and bought coins do not expire | [Apple guideline 3.1.1](https://developer.apple.com/app-store/review/guidelines/) | S1, S2, S3 |
| Account deletion inside the app | [Apple guideline 5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/) | P9 |
| Public child-safety standards, in-app reporting, a named safety contact and action on abuse material | [Google Child Safety Standards](https://support.google.com/googleplay/android-developer/answer/14747720?hl=en-GB) | R1, website, named owner |
| Anonymous and random chat apps fall under new age-restriction rules and must not target children | [Google Play 2026 update](https://support.google.com/googleplay/android-developer/answer/17134731?hl=en) | O4, 18+ listing, minors blocked in Play Console |

### India requirements

| Requirement | Limit | Where it is met |
| --- | --- | --- |
| Remove content after a court order or authorised government notice ([IT Rules, amended February 2026](https://chambers.com/articles/government-notifies-information-technology-amendment-rules-2026)) | 3 hours | Legal queue in the moderator console, with an on-call owner |
| Remove nudity, sexual, impersonation or morphed-image content after a complaint (same rules) | 2 hours | R1, top-priority queue |
| Act on complaints about other unlawful content (same rules) | 36 hours | R1, second-priority queue |
| Resolve user complaints to the Grievance Officer (same rules) | 7 days | P6, R3 |
| Separate privacy notice, and consent that is as easy to withdraw as to give ([DPDP Rules 2025](https://www.mondaq.com/india/privacy-protection/1707558/digital-personal-data-protection-rules-2025-highlights)) | From 13 May 2027 | O5, P6 |
| Tell the Data Protection Board and affected users about a data breach (same rules) | Without delay, with a full report to the Board in 72 hours | Incident plan |
| Keep personal data and logs for a minimum period, even after account deletion (same rules) | At least 1 year | P9, Privacy Policy |
| Verified parental consent for anyone under 18 (same rules) | From 13 May 2027 | O4 keeps under-18s out |
| Register the business, sender ID and message templates before sending SMS codes ([DLT system](https://alibabacloud.com/help/en/sms/user-guide/a2p-sms-messaging-regulations-for-india)) | Before launch | O3 |

Build the privacy items for release 1 instead of waiting for May 2027.

Policies were checked in December 2026. Recheck them before submission, and have an Indian technology lawyer confirm the India table, including cyber-incident reporting and data retention.

## 11. Technical requirements

ShyPy needs low-latency audio, live presence and a request system that never matches one person into two calls. The stack below is a proposal.

### Proposed stack

| Part | Proposal | Why |
| --- | --- | --- |
| Mobile apps | React Native, with native modules for calls | One codebase for iOS and Android |
| API and matching | Go services over HTTPS and WebSocket | Handles many live connections cheaply |
| Voice and video | WebRTC through a media server such as LiveKit | One system for one-to-one calls and rooms |
| Main database | PostgreSQL | Accounts, topics, clubs and the coin ledger |
| Presence, limits, request timers | Redis | Fast expiry and atomic locks |
| Media files | Object storage with a CDN | Photos, voice messages and gifts |
| Push and ringing | APNs, FCM, CallKit and Android telecom | Reliable incoming calls |
| Moderator console | React web app | Internal use only |

### Performance targets

| Measure | Target |
| --- | --- |
| Acceptance to hearing each other | Under 2 seconds for 95% of calls |
| One-way audio delay | Under 250 ms for 95% of calls |
| Calls that connect | 98% |
| Calls that drop | Under 2% |
| Feed first load on 4G | Under 1.5 seconds |
| Chat message delivery | Under 500 ms |
| Crash-free sessions | 99.7% |
| Service uptime | 99.9% a month |

### Main data objects

| Object | Key fields |
| --- | --- |
| User | id, nickname, birth date (encrypted), gender, country, languages, interests, rating, plan, status |
| Topic | id, author, text, language, category, audience, calls allowed, promoted until, status |
| Comment | id, topic, author, parent, text, status |
| Talk request | id, from, to, topic, note, status, expires at |
| Call | id, participants, type, topic, start, end, end reason |
| Rating | call, from, to, stars, tags, weight |
| Club and membership | club id, leader, access, room rules, member, role, status |
| Live room | id, club, moderators, speakers, listeners, start, end |
| Conversation and message | id, participants, type, body, media, delivery status |
| Coin entry | id, user, amount, reason, reference, balance after |
| Report and action | id, reporter, target, reason, evidence, decision, moderator |

### Backend rules

- Accepting a request locks both users in one atomic step, so a second acceptance fails cleanly.
- Request states are waiting, accepted, declined, cancelled and expired. A finished state never changes.
- The coin ledger is append-only. Each purchase and gift carries a unique key so a retry cannot charge twice.
- Limits, blocks and roles are enforced on the server. The app only reflects them.
- Encrypt traffic and stored personal data. Media tokens last for one call.
- Emulators and modified apps are limited or refused.

### Analytics events

| Funnel | Events |
| --- | --- |
| Onboarding | welcome\_view, signin\_success, age\_pass, rules\_accept, profile\_done, onboarding\_done |
| Topics | topic\_create, topic\_view, comment\_create, topic\_promote |
| Calls | request\_send, request\_accept, request\_decline, request\_expire, call\_connect, call\_end, call\_rate |
| Carousel | carousel\_view, card\_skip, card\_undo, card\_request |
| Clubs | club\_view, club\_join, room\_start, room\_join, room\_leave |
| Money | plus\_view, plus\_buy, coins\_buy, gift\_send |
| Safety | report\_send, block, restriction\_apply, appeal\_send, appeal\_result |

Every event carries user ID, screen ID, app version, platform, country and plan. Never log message text, topic text or audio.

## 12. Release plan, risks and open decisions

Release 1 proves that strangers will ask, accept and enjoy a call. Clubs and spending follow once that loop works.

### Releases

| Release | Screens | Move on when |
| --- | --- | --- |
| 1. Talk | O1–O8, H1–H4, H7, C1–C4, C7, C8, M1–M3, P1–P4, P6–P9, R1–R3, moderator console | 60% of topics get a response in 5 minutes, and 80% of calls are rated 4 or 5 |
| 2. Belong | K1–K6, H6, C6 | 25% of weekly users visit a club |
| 3. Earn | S1–S3, H5, P5 | Paying users reach 2% of monthly users |
| 4. See | C5 video, then the app in Tamil, Telugu, Bengali and Marathi | Video reports stay below the voice report rate |

Hide entry points to later screens until they ship. The free daily limits also start with release 3.

### Risks

| Risk | Response |
| --- | --- |
| App stores treat ShyPy as random or anonymous chat | No random pairing, lasting profiles, topics first, clear review notes and a demo account |
| Rejection as a copycat, or a legal claim | Own name, logo, layouts, icons, illustrations and wording. Run a trademark search before launch |
| Too few people online at once | Launch in English and Hindi, run fixed evening “talk hours”, and recruit hosts before launch |
| Harassment, especially of women | Request controls, blur on photos, fast reports, and lower reach for repeat offenders |
| Under-18s get in | Age signals, verification on doubt, and priority review of underage reports |
| Group reporting used as a weapon | Weighted reports, human review and appeals |
| Media server costs grow | Voice first, room caps and per-minute cost tracking |

### Open decisions

- [ ] Confirm English and Hindi as the launch languages
- [ ] Confirm the proposed rupee prices
- [ ] Which provider verifies age when signals disagree
- [ ] Who is the Grievance Officer, and whether the English and Hindi moderation team is in-house or outsourced
- [ ] Whether “ShyPy” clears an Indian trademark search and is available on both stores
- [ ] Success targets in section 1
