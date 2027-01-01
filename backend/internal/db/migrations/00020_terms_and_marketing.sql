-- +goose Up

-- The terms of use, one row for each version, so that what somebody accepted stays readable. The
-- newest is the live one. A new version is a row like the one below, in a migration of its own, and
-- everybody is asked again. The page at /terms shows the same text and number.
CREATE TABLE terms (
    version    int PRIMARY KEY,
    text_ar    text NOT NULL,
    text_en    text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE terms_accepted (
    user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    version     int NOT NULL REFERENCES terms,
    language    text NOT NULL CHECK (language IN ('ar', 'en')),
    accepted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, version)
);
INSERT INTO terms (version, text_ar, text_en) VALUES (1,
'# شروط الاستخدام
قواعد استخدام موقع وتطبيق شوفني باسكت للاعيبة وأولياء الأمور والمدربين والأندية.
دي مسودة، ولسه مش سارية.
محامي لسه هيراجعها. الموقع في فترة تجربة بلاعيبة وهميين، فما تكتبش بيانات حقيقية.
## إحنا بنعمل إيه
بنعرّف مدربين الأندية ولاعيبة السلة ببعض، وبنوصّل دعوة التمرينة. إحنا مش نادي ولا وكيل لاعيبة، ومش بنختار مين يتقبل.
وجود كارت مش معناه إن مدرب هيشوفه أو إن فيه دعوة أو مكان في فريق. ومعلومات الكارت من كلام اللاعب وأهله، وإحنا ما اتأكدناش من الطول ولا الوزن ولا الأندية ولا الإحصائيات.
الموقع مجاني في فترة التجربة.
## الحسابات
- أي لاعب تحت ١٨ سنة يقدر يسجل بنفسه، وحسابه مش بيشتغل غير لما ولي أمره يوافق. ومن ١٨ سنة بيفتح حسابه لوحده.
- اكتب تاريخ ميلادك الحقيقي. لو شكّينا إن صاحب الحساب أصغر من ١٨، الحساب ممكن يقف لحد ما ولي أمره يوافق.
- لما تتم ١٨ سنة، لازم توافق بنفسك عشان حسابك وكارتك يكمّلوا.
- اللي بيوافق لازم يكون ولي أمر اللاعب فعلًا.
- حسابات المدربين وإداريين الأندية إحنا بنضيفها، وما بتشتغلش قبل ما نراجع الهوية والصفة في النادي.
- الحساب لصاحبه بس. ما تديش الكود لأي حد، حتى لو قال إنه مننا.
## الكارت والصورة والفيديو
- اكتب معلومات صح، وارفع صورة وفيديو للاعب نفسه وبس. الفيديو يكون سلة، والصورة من غير حد تاني فيها.
- لو فيه أطفال تانيين باينين في الفيديو، لازم أهلهم يكونوا موافقين.
- ما تحطش في الكارت أو الصورة أو الفيديو رقم تليفون أو عنوان أو اسم مدرسة أو حساب سوشيال ميديا.
- ممنوع أي محتوى جنسي أو عنيف أو مهين، أو حاجة مش من حقك تنشرها.
- الصور والفيديوهات بتفضل بتاعتك. بتسمح لنا نحفظها ونجهّزها ونعرضها في الموقع لكل اللي عندهم حساب مفتوح، لحد ما تمسحها أو الموافقة تتسحب.
- حد مننا بيراجع كل كارت وصورة وفيديو قبل ما يظهر لأي حد تاني، وممكن نرفضه أو نوقفه.
## استخدامنا للصور والفيديوهات في التسويق
- لسه ما بدأناش نستخدم حاجة في التسويق. ولما نبدأ، هنستخدم بس اللي صاحبه، أو ولي أمره لو تحت ١٨، قبل الشروط دي ووافق على نص موافقة بيقول التسويق بوضوح.
- الموقع خدمة مجانية، وفي المقابل بتسمح لنا نستخدم الصور والفيديوهات وبيانات الكارت اللي بترفعها في التسويق للموقع، زي صفحاتنا على السوشيال ميديا وإعلاناتنا، ومن غير مقابل مادي. مش هنبيعها ولا نديها لحد يسوّق بيها لنفسه.
- من ١٨ سنة، اللي بيرفع هو اللي بيدّي الإذن، وبيأكد إن ده من حقه. ولو فيه حد تاني باين، لازم يكون موافق هو كمان.
- لو اللاعب تحت ١٨ سنة، الإذن بييجي من ولي أمره لما يقبل الشروط، حتى لو اللاعب هو اللي رفع. والإذن جزء من الشروط للكل، مش اختيار لوحده.
- مش هننشر في التسويق رقم تليفون ولا تاريخ الميلاد ولا النادي الحالي للاعب تحت ١٨.
- لو الموافقة اتسحبت أو مدتها خلصت، أو اللاعب تم ١٨ سنة ولسه ما وافقش بنفسه، أو الحساب اتمسح، بنوقّف الاستخدام ونشيل اللي على صفحاتنا. اللي ناس تانية نسخته قبلها مش هنقدر نرجّعه. وتقدر كمان تطلب مننا نوقّف التسويق لوحده، والكارت يفضل زي ما هو.
## المدربين والأندية
- اللي بتشوفه هنا لاختيار لاعب لناديك وبس. ممنوع تبعته لأي حد بره المسؤولين عن الاختيار في النادي.
- ممنوع تطلب من اللاعب أو أهله فلوس أو هدايا مقابل تمرينة أو مكان في الفريق. لو التمرينة ليها تكلفة، اكتبها في الدعوة.
- ممنوع تتواصل مع لاعب تحت ١٨ من ورا ولي أمره.
- دعوة التمرينة بتوصل للاعب على طول، وتحت ١٨ ولي الأمر هو اللي بيرد. التمرينة في الميعاد والمكان المكتوبين، وأي تغيير محتاج موافقة جديدة. وإداري النادي والمراجع عندنا بيوصلهم إشعار ويقدروا يلغوها.
- لو اللاعب تحت ١٨، النادي مسؤول عن سلامته من ساعة ما يستلمه لحد ما يسلّمه.
## كل اللي بيشوف الكروت
- ممنوع تصوّر كارت أو صورة أو فيديو لحد تاني، أو تنزّله، أو تنشره بره الموقع.
- ممنوع تستخدم اللي شفته عشان توصل للاعب أو تضايقه. المدرب اللي عايز لاعب يبعت دعوة من هنا.
## ولي الأمر
- القرار ليك لحد ما اللاعب يتم ١٨ سنة: توافق أو ترفض أو تسحب موافقتك في أي وقت، ومن غير ما تقول السبب. من ١٨ سنة القرار للاعب نفسه.
- إحنا مش بنراجع مكان التمرينة قبل ما الدعوة توصلك، ولا النادي بيأكدها عندنا. فقبل أي تمرينة، كلّم النادي على رقمه الرسمي اللي في الدعوة واتأكد.
- لو حد طلب فلوس أو غيّر المكان بره الموقع، ما تروحش وبلّغنا.
## البلاغات ووقف الحسابات
أي حد داخل بحسابه يقدر يبلّغ. ولي الأمر، أو اللاعب من ١٨ سنة، يقدر كمان يحظر مدرب أو نادي. وممكن نخفي كارت أو نوقف حساب على طول لو فيه خطر على طفل أو مخالفة للشروط.
البلاغ هنا مش بديل عن النجدة. لو فيه خطر دلوقتي، كلّم الشرطة على ١٢٢ أو خط نجدة الطفل ١٦٠٠٠.
## لو عايز تمشي
تقدر تمسح حسابك في أي وقت من صفحة مسح الحساب.
## اللي المحامي لسه هيكتبه
- [لسه هيتحدد: حدود مسؤوليتنا ومسؤولية النادي]
- [لسه هيتحدد: القانون والمحكمة المختصة لو حصل خلاف]
## تكلّمنا إزاي
- المسؤول: [لسه هيتحدد: اسم المسؤول عن الموقع]
- العنوان: [لسه هيتحدد: العنوان]
- إيميل: [لسه هيتحدد: إيميل التواصل]
- تليفون: [لسه هيتحدد: رقم التواصل]
بياناتك بنتعامل معاها حسب سياسة الخصوصية.',
'# Terms of use
The rules of the Shoofni Basket website and app, for players, guardians, coaches and clubs.
This is a draft and not in force yet.
A lawyer still has to review it. The site is in a trial with made-up players, so please enter no real details.
## What we do
We bring club coaches and basketball players together and carry the invitation to a tryout. We are not a club or a players'' agent, and we don''t choose who is accepted.
Having a card doesn''t mean a coach will see it, or that there will be an invitation or a place in a team. What the card says comes from the player and family, and we have not verified the height, weight, clubs or statistics.
The site is free during the trial.
## Accounts
- Any player under 18 can sign up, and the account works only once their guardian agrees. From 18 a player opens an account alone.
- Give your real date of birth. If we think the owner of an account is under 18, it may stop until their guardian agrees.
- When you turn 18, you have to agree for yourself for your account and card to go on.
- Whoever agrees must really be the player''s guardian.
- We add the accounts of coaches and club officers, and they work only after we check their identity and club role.
- An account is for its owner only. Never give the code to anyone, even if they say they are from us.
## The card, photo and video
- Write what is true, and upload only a photo and videos of the player themselves. The videos show basketball, and the photo shows nobody else.
- If other children can be recognised in the video, their parents must agree.
- Put no phone number, address, school name or social media account in the card, photo or video.
- No sexual, violent or degrading content, and nothing you have no right to share.
- Your photos and videos stay yours. You let us store them, prepare them and show them on the site to everyone with an open account, until you delete them or consent is withdrawn.
- One of us reviews every card, photo and video before anyone else sees it, and we may refuse or stop it.
## Our use of photos and videos in marketing
- We haven''t started using anything in marketing. When we do, we use only what comes from a player who accepted these terms, or whose guardian did if the player is under 18, and who agreed the same way to a consent text that clearly names marketing.
- The site is a free service. In return you let us use the photos, videos and card details you upload to market the site, such as on our social media pages and in our advertisements, without payment. We don''t sell them or give them to others for their own marketing.
- From 18, whoever uploads gives the permission, and confirms that it is theirs to give. Anyone else who can be recognised must have agreed too.
- If the player is under 18, the permission comes from their guardian, who accepts these terms, also when the player did the uploading. It is part of the terms for everyone, not a separate choice.
- In marketing we never publish a phone number, the date of birth, or the current club of a player under 18.
- If consent is withdrawn or runs out, if the player turns 18 and hasn''t agreed for themselves yet, or if the account is deleted, we stop using them and take them off our own pages. We can''t take back what others copied before that. You can also ask us to stop marketing alone, and the card stays as it is.
## Coaches and clubs
- What you see here is only for choosing players for your club. Don''t send it to anyone outside those who choose players at the club.
- Never ask a player or family for money or gifts in return for a tryout or a place in the team. If a tryout costs something, write it in the invitation.
- Never contact a player under 18 behind their guardian''s back.
- An invitation to a tryout goes to the player at once, and under 18 the guardian answers. The tryout is at the time and place written, and any change needs a new yes. The club officer and our reviewers are told, and can call it off.
- For a player under 18, the club is responsible for their safety from the moment it receives them until it hands them back.
## Everyone who sees the cards
- Don''t record, download or publish another person''s card, photo or video outside the site.
- Don''t use what you saw to find or bother a player. A coach who wants a player sends an invitation here.
## The guardian
- The decision is yours until the player turns 18: agree, decline or withdraw at any time, without giving a reason. From 18 it is the player’s own.
- We don''t check the place of a tryout before the invitation reaches you, and the club doesn''t confirm it with us. So before any tryout, call the club on its official number in the invitation and check.
- If anyone asks for money or changes the place outside the site, don''t go, and report it.
## Reports and stopping accounts
Anyone signed in can send a report. A guardian, or a player of 18 or over, can also block a coach or a club. We may hide a card or stop an account at once if a child is at risk or these terms are broken.
A report here doesn''t replace emergency help. If there is danger now, call the police on 122 or the child helpline on 16000.
## Leaving
You can delete your account at any time from the deletion page.
## What the lawyer still has to write
- [To be settled: the limits of our responsibility and the club''s]
- [To be settled: the law and the court for a dispute]
## How to reach us
- Responsible: [To be settled: who runs the site]
- Address: [To be settled: address]
- Email: [To be settled: contact email]
- Phone: [To be settled: contact number]
We handle your data under the privacy policy.');

-- Texts that name marketing. Without a yes to one of them nothing is used there. An older yes keeps
-- the card as visible as it was.
ALTER TABLE consent_texts ADD COLUMN marketing boolean NOT NULL DEFAULT false;
INSERT INTO consent_texts (kind, version, body_ar, body_en, valid_days, everyone) VALUES
('show_profile', 4,
 'مسودة للتجربة: موافق إن بطاقة اللاعب وصورته وفيديوهاته، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء أمورهم، مش المدربين بس. اللي مالوش حساب مش هيشوفهم على الموقع. وموافق كمان إن الموقع يستخدم الصورة والفيديوهات وبيانات البطاقة في التسويق له، زي صفحاته على السوشيال ميديا وإعلاناته، ومن غير مقابل مادي، ووقتها أي حد ممكن يشوفهم حتى من غير حساب. التسويق مفيهوش رقم تليفون ولا تاريخ الميلاد ولا النادي الحالي. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة والأندية اللي لعب فيها، ومنها ناديه الحالي لو اتكتب، وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد ولا اسمي. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا، والموقع يوقّف استخدامهم في التسويق ويشيلهم من صفحاته. اللي ناس تانية نسخته قبلها مش هنقدر نرجّعه.',
 'Trial draft: I agree that the player''s card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and their guardians, not only coaches. People without an account can''t see them on the site. I also agree that the site may use the photo, videos and card details to market itself, such as on its social media pages and in its advertisements, without payment, where anyone may see them, also without an account. Marketing never includes a phone number, the birth date or the current club. The card shows first name, age, position, height, weight, governorate, the clubs the player has played for (including the current one, if it is entered) and playing details. It doesn''t show a phone number, the birth date or my name. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted. The site stops using them in marketing and takes them off its own pages. What others copied before that can''t be taken back.', 180, true),
('show_own_profile', 4,
 'مسودة للتجربة: عندي 18 سنة أو أكتر، وموافق إن بطاقتي وصورتي وفيديوهاتي، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء الأمور، مش المدربين بس. اللي مالوش حساب مش هيشوفهم على الموقع. وموافق كمان إن الموقع يستخدم الصورة والفيديوهات وبيانات البطاقة في التسويق له، زي صفحاته على السوشيال ميديا وإعلاناته، ومن غير مقابل مادي، ووقتها أي حد ممكن يشوفهم حتى من غير حساب. التسويق مفيهوش رقم تليفون ولا تاريخ الميلاد. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة والأندية اللي لعبت فيها، ومنها ناديّ الحالي لو اتكتب، وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا، والموقع يوقّف استخدامهم في التسويق ويشيلهم من صفحاته. اللي ناس تانية نسخته قبلها مش هنقدر نرجّعه.',
 'Trial draft: I am 18 or older, and I agree that my card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and guardians, not only coaches. People without an account can''t see them on the site. I also agree that the site may use the photo, videos and card details to market itself, such as on its social media pages and in its advertisements, without payment, where anyone may see them, also without an account. Marketing never includes a phone number or the birth date. The card shows first name, age, position, height, weight, governorate, the clubs I have played for (including the current one, if it is entered) and playing details. It doesn''t show a phone number or the birth date. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted. The site stops using them in marketing and takes them off its own pages. What others copied before that can''t be taken back.', 180, true)
ON CONFLICT DO NOTHING;
UPDATE consent_texts SET marketing = true WHERE version = 4 AND kind IN ('show_profile', 'show_own_profile');
INSERT INTO notifications (user_id, kind, player_id)
SELECT c.granted_by, 'new_yes_needed', c.player_id FROM consents c
WHERE c.kind IN ('show_profile', 'show_own_profile') AND c.version = 3 AND c.withdrawn_at IS NULL AND c.expires_at > now();

-- The family, or the adult player, asked a reviewer for no marketing. The card stays visible.
ALTER TABLE players ADD COLUMN no_marketing boolean NOT NULL DEFAULT false;

-- +goose StatementBegin
-- Who still has to accept the live terms. A player under 18 accepts nothing: their guardian does.
-- Reviewers run the site.
CREATE FUNCTION terms_wanted(who uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM users u WHERE u.id = who AND NOT u.is_reviewer)
       AND NOT EXISTS (SELECT 1 FROM player_accounts a WHERE a.id = who AND age_today(birth_of(a.id)) < 18)
       AND NOT EXISTS (SELECT 1 FROM terms_accepted t WHERE t.user_id = who AND t.version = (SELECT max(version) FROM terms))
$$;

-- The one answer to whether a player's photo, clips and card may be used to market the site. Nothing
-- uses them yet. Ask again right before each use, and see "Not built now" in docs/specs/who-sees-cards.md.
CREATE FUNCTION may_use_in_marketing(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT player_is_visible(player) AND EXISTS (
        SELECT 1 FROM players p
        JOIN terms_accepted a ON a.user_id = p.guardian_id AND a.version = (SELECT max(version) FROM terms)
        JOIN consents c ON c.player_id = p.id AND c.granted_by = p.guardian_id AND c.withdrawn_at IS NULL AND c.expires_at > now()
             AND c.kind = CASE WHEN p.player_user_id = p.guardian_id THEN 'show_own_profile' ELSE 'show_profile' END
        JOIN consent_texts t ON t.kind = c.kind AND t.version = c.version AND t.marketing
        WHERE p.id = player AND NOT p.no_marketing)
$$;
-- +goose StatementEnd

-- +goose Down
-- The new consent texts stay, and allow all that version 3 does.
DROP FUNCTION may_use_in_marketing, terms_wanted;
ALTER TABLE players DROP COLUMN no_marketing;
ALTER TABLE consent_texts DROP COLUMN marketing;
DROP TABLE terms_accepted, terms;
