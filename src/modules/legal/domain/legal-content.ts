import type { LegalDocKind } from '@/config/legal';

export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

/**
 * DRAFT legal text, written from what the app actually does. It has NOT been reviewed by a lawyer.
 * Tokens {business} {address} {grievanceName} {grievanceEmail} {supportEmail} {supportPhone} are filled from
 * src/config/legal.ts. Items in [square brackets … to be confirmed] are open business/legal decisions.
 */
const EN: Record<LegalDocKind, LegalSection[]> = {
  terms: [
    {
      heading: '1. About DriverSetu',
      paragraphs: [
        'DriverSetu is an online platform, operated by {business} ({address}), that connects vehicle owners ("Customers") with independent, verified professional drivers ("Drivers") who drive the Customer\'s own vehicle.',
        'DriverSetu is not a taxi or cab service. We do not own, lease or provide vehicles. [Whether Drivers are independent contractors or engaged in another way — to be confirmed by counsel.]',
      ],
    },
    {
      heading: '2. Eligibility and accounts',
      bullets: [
        'You must be at least 18 years old and able to enter into a binding contract under Indian law.',
        'You must give accurate information (name, mobile number, email) and keep it up to date.',
        'You are responsible for keeping your password and your trip PIN confidential and for activity on your account.',
        'Drivers must hold a valid driving licence and complete identity and licence verification (KYC). A Driver appears to Customers only after DriverSetu approves their verification and profile.',
      ],
    },
    {
      heading: '3. Where the service is available',
      paragraphs: [
        'DriverSetu is currently available only in Jabalpur, Madhya Pradesh. Pickup locations, driver profiles and bookings outside this area are not supported. We may add more cities later.',
      ],
    },
    {
      heading: '4. Bookings',
      bullets: [
        'A booking is a request sent to a Driver. It becomes confirmed only when the Driver accepts it.',
        "Packages: hourly, half-day (4 hours) and full-day (8 hours). The estimated fare shown before you book is the Driver's hourly rate multiplied by the booked hours.",
        "The final amount is confirmed when the trip is completed. [Treatment of extra hours, waiting time, tolls, parking, food and the Driver's outstation allowance — to be confirmed.]",
        'A Driver cannot be booked for overlapping times.',
      ],
    },
    {
      heading: '5. Trip PIN',
      paragraphs: [
        'Each Customer has a fixed 4-digit trip PIN. The Customer gives the PIN to the Driver when the trip begins; the Driver enters it to start the trip. Do not share your PIN with anyone other than your assigned Driver at the start of the trip. You can change your PIN at any time from your account.',
      ],
    },
    {
      heading: '6. Payments',
      bullets: [
        'Customers can pay online (through Razorpay) or in cash to the Driver where cash is offered.',
        'Where online payment at booking is offered, the full fare is paid when the booking request is made. The Driver does not see the request until the payment succeeds. See the Cancellation & Refund Policy for refunds.',
        'DriverSetu charges the Driver a platform commission on completed trips [commission rate and who bears it — to be confirmed]. Commission on cash trips is shown to the Driver as due to DriverSetu [recovery method — to be confirmed].',
        '[GST, TDS and invoicing treatment — to be confirmed by a tax advisor.]',
        'We do not store your card or UPI details; payments are processed by our payment partner.',
      ],
    },
    {
      heading: '7. Customer responsibilities',
      bullets: [
        'You must own or lawfully control the vehicle, and it must be roadworthy, registered and validly insured.',
        'You are responsible for the vehicle, its documents, challans, tolls and fuel unless otherwise agreed with the Driver.',
        'You must treat Drivers respectfully and use the vehicle only for lawful purposes.',
      ],
    },
    {
      heading: '8. Driver responsibilities',
      bullets: [
        'Drive safely, follow all traffic laws, and carry a valid licence on every trip.',
        "Take good care of the Customer's vehicle and belongings and be punctual.",
        'Do not drive under the influence of alcohol or drugs, or use the vehicle for any purpose other than the agreed trip.',
        'Keep verification documents valid; DriverSetu may remove a Driver whose documents lapse or whose conduct breaches these Terms.',
      ],
    },
    {
      heading: '9. Prohibited conduct',
      bullets: [
        'Providing false information or impersonating another person.',
        'Taking a booked trip or payment outside the platform to avoid fees.',
        'Harassment, discrimination, violence or any unlawful activity.',
        'Attempting to interfere with, copy or misuse the platform.',
      ],
    },
    {
      heading: '10. Reviews and disputes',
      paragraphs: [
        "After a trip, Customers can rate and review the Driver. Reviews must be honest and lawful. If there is a problem with a trip or payment, either party can raise a dispute in the app; DriverSetu will review it and record a resolution. [Dispute timelines and the scope of DriverSetu's decisions — to be confirmed.]",
      ],
    },
    {
      heading: '11. Our role and liability',
      paragraphs: [
        'DriverSetu provides a platform that helps Customers find and book Drivers. The driving service is provided by the Driver. To the extent permitted by law, DriverSetu is not liable for the acts or omissions of Drivers or Customers, or for loss or damage arising during a trip. [Liability limits, insurance and accident/damage handling — to be reviewed and drafted by counsel.]',
      ],
    },
    {
      heading: '12. Suspension and termination',
      paragraphs: [
        'We may suspend or close an account that breaches these Terms, is used fraudulently, or puts others at risk. You can stop using the service at any time.',
      ],
    },
    {
      heading: '13. Changes to these Terms',
      paragraphs: [
        'We may update these Terms. The updated version will show a new date, and continued use after the change means you accept it. We will ask for your acceptance again where the law requires.',
      ],
    },
    {
      heading: '14. Governing law',
      paragraphs: [
        'These Terms are governed by the laws of India. [Courts with jurisdiction — Jabalpur, Madhya Pradesh — to be confirmed.]',
      ],
    },
    {
      heading: '15. Contact and grievances',
      paragraphs: [
        'Grievance Officer: {grievanceName}, {grievanceEmail}.',
        'Support: {supportEmail}, {supportPhone}. Registered office: {address}.',
      ],
    },
  ],
  privacy: [
    {
      heading: '1. Who we are',
      paragraphs: [
        '{business} ({address}) operates DriverSetu. This policy explains what personal data we collect, why, and the choices you have, in line with Indian law including the Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000.',
      ],
    },
    {
      heading: '2. Data we collect',
      bullets: [
        'Account details: name, mobile number, email address, password (stored only as a secure hash), preferred language, city.',
        'Customers: saved addresses, vehicles (make/model, registration number, transmission), booking preferences.',
        'Drivers: profile details (experience, languages, areas), availability, and verification (KYC) documents such as driving licence and identity proof.',
        'Trips and payments: bookings, trip status events, fares, payment status and references, refunds, reviews and disputes. We do not store full card or UPI details.',
        'Technical data: IP address, device and browser information, session records and security logs. If you enable notifications, a push-notification subscription for your browser.',
      ],
    },
    {
      heading: '3. Why we use it',
      bullets: [
        'To create and secure your account and verify drivers.',
        'To match Customers with Drivers, run bookings and trips, and process payments, refunds and earnings.',
        'To send OTPs, verification and password-reset messages, and booking and payment notifications.',
        'To prevent fraud, resolve disputes, keep records the law requires, and improve the service.',
      ],
    },
    {
      heading: '4. Who we share it with',
      bullets: [
        "The other party to a booking: a Driver sees the Customer's name, pickup location, vehicle details and booking details; a Customer sees the Driver's public profile and, for a confirmed booking, what is needed to complete the trip.",
        'Service providers that run the platform: payment processing (Razorpay), SMS delivery (MSG91), email delivery (Brevo or Resend), hosting and database providers (Vercel, Supabase). [Final list of processors and where data is stored — to be confirmed.]',
        'Authorities, where required by law or to protect rights and safety.',
        'We do not sell your personal data.',
      ],
    },
    {
      heading: '5. Verification documents',
      paragraphs: [
        'Driver KYC documents are used only to verify identity and eligibility and are visible only to authorised DriverSetu staff. [Storage location, encryption and access controls for KYC documents — to be confirmed.]',
      ],
    },
    {
      heading: '6. How long we keep data',
      paragraphs: [
        '[Retention periods for account, trip, payment and KYC data — to be confirmed.] We keep records for as long as needed for the purposes above and to meet legal, tax and accounting duties.',
      ],
    },
    {
      heading: '7. Security',
      paragraphs: [
        'We use encrypted connections, hashed passwords, signed sessions and access controls. No system is completely secure; please keep your password and trip PIN private.',
      ],
    },
    {
      heading: '8. Your rights',
      bullets: [
        'Access the personal data we hold about you and ask for it to be corrected or updated.',
        'Ask us to erase your data or close your account, subject to records we must keep by law.',
        'Withdraw consent for optional processing such as notifications.',
        'Nominate someone to exercise your rights, and complain to us or to the Data Protection Board of India.',
      ],
      paragraphs: ['To use these rights, contact the Grievance Officer below.'],
    },
    {
      heading: '9. Cookies',
      paragraphs: [
        'We use only essential cookies, such as the secure session cookie that keeps you signed in and a language preference. We do not use advertising cookies. [Confirm if analytics will be added.]',
      ],
    },
    {
      heading: '10. Children',
      paragraphs: [
        'DriverSetu is not for people under 18, and we do not knowingly collect data from them.',
      ],
    },
    {
      heading: '11. Changes and contact',
      paragraphs: [
        'We may update this policy and will change the date above when we do.',
        'Grievance Officer: {grievanceName}, {grievanceEmail}. Support: {supportEmail}, {supportPhone}. Registered office: {address}.',
      ],
    },
  ],
  cancellation: [
    {
      heading: '1. Summary',
      bullets: [
        'You can cancel a booking free of charge before the trip starts.',
        'If a Driver declines your request, you get a full refund.',
        'If you paid online at booking and the booking is declined, cancelled or expires unpaid-and-unaccepted, the full amount is refunded to the original payment method.',
        'Cash bookings have nothing to refund, because no money is taken in advance.',
      ],
    },
    {
      heading: '2. Cancelling a booking (Customer)',
      paragraphs: [
        'You can cancel from My Bookings while the booking is requested or accepted. There is currently no cancellation fee. [Any cancellation fee or limit close to the start time — to be confirmed.]',
      ],
    },
    {
      heading: '3. Driver declines or does not respond',
      paragraphs: [
        'If the Driver declines, the booking is closed and any online payment is refunded in full. A paid request with no Driver response stays open until you cancel it, and you then get a full refund. [Automatic expiry of unanswered paid requests — to be confirmed.]',
      ],
    },
    {
      heading: '4. Unpaid online bookings',
      paragraphs: [
        'When you choose to pay online at booking, the request reaches the Driver only after payment. A request that is not paid within 30 minutes is cancelled automatically. If a payment arrives after the booking was closed, it is refunded.',
      ],
    },
    {
      heading: '5. How refunds are paid',
      paragraphs: [
        'Refunds go back to the original payment method through our payment partner. [Refund processing time — for example 5–7 business days depending on your bank — to be confirmed.] If a refund attempt fails, we retry it automatically.',
      ],
    },
    {
      heading: '6. After the trip has started',
      paragraphs: [
        '[Refunds after the trip has started, partial trips, Driver no-show, Customer no-show, and waiting-time rules — to be confirmed.] If something went wrong with a trip, raise a dispute from your trip page and DriverSetu will review it.',
      ],
    },
    {
      heading: '7. Contact',
      paragraphs: [
        'Questions about a refund: {supportEmail}, {supportPhone}. Grievance Officer: {grievanceName}, {grievanceEmail}.',
      ],
    },
  ],
};

const HI: Record<LegalDocKind, LegalSection[]> = {
  terms: [
    {
      heading: '1. DriverSetu के बारे में',
      paragraphs: [
        'DriverSetu एक ऑनलाइन प्लेटफ़ॉर्म है, जिसे {business} ({address}) संचालित करता है। यह वाहन मालिकों ("ग्राहक") को स्वतंत्र, सत्यापित पेशेवर ड्राइवरों ("ड्राइवर") से जोड़ता है, जो ग्राहक की अपनी गाड़ी चलाते हैं।',
        'DriverSetu कोई टैक्सी या कैब सेवा नहीं है। हम वाहन के मालिक नहीं हैं और न ही वाहन उपलब्ध कराते हैं। [ड्राइवर स्वतंत्र ठेकेदार हैं या किसी अन्य रूप में जुड़े हैं — वकील द्वारा पुष्टि होनी है।]',
      ],
    },
    {
      heading: '2. पात्रता और खाते',
      bullets: [
        'आपकी आयु कम से कम 18 वर्ष होनी चाहिए और आप भारतीय कानून के तहत अनुबंध करने में सक्षम होने चाहिए।',
        'आपको सही जानकारी (नाम, मोबाइल नंबर, ईमेल) देनी होगी और उसे अद्यतन रखना होगा।',
        'अपना पासवर्ड और ट्रिप PIN गोपनीय रखना तथा अपने खाते की गतिविधि की ज़िम्मेदारी आपकी है।',
        'ड्राइवर के पास वैध ड्राइविंग लाइसेंस होना चाहिए और उन्हें पहचान तथा लाइसेंस सत्यापन (KYC) पूरा करना होगा। DriverSetu द्वारा सत्यापन और प्रोफ़ाइल स्वीकृत होने के बाद ही ड्राइवर ग्राहकों को दिखता है।',
      ],
    },
    {
      heading: '3. सेवा कहाँ उपलब्ध है',
      paragraphs: [
        'DriverSetu अभी केवल जबलपुर, मध्य प्रदेश में उपलब्ध है। इस क्षेत्र के बाहर के पिकअप स्थान, ड्राइवर प्रोफ़ाइल और बुकिंग समर्थित नहीं हैं। हम बाद में और शहर जोड़ सकते हैं।',
      ],
    },
    {
      heading: '4. बुकिंग',
      bullets: [
        'बुकिंग ड्राइवर को भेजा गया अनुरोध है। यह तभी पक्की होती है जब ड्राइवर इसे स्वीकार करे।',
        'पैकेज: प्रति घंटा, हाफ़-डे (4 घंटे) और फ़ुल-डे (8 घंटे)। बुकिंग से पहले दिखाया गया अनुमानित किराया ड्राइवर की प्रति घंटा दर को बुक किए गए घंटों से गुणा करके निकाला जाता है।',
        'अंतिम राशि यात्रा पूरी होने पर तय होती है। [अतिरिक्त घंटे, प्रतीक्षा समय, टोल, पार्किंग, भोजन और आउटस्टेशन भत्ते का नियम — पुष्टि होनी है।]',
        'एक ड्राइवर को एक-दूसरे से टकराते समय पर बुक नहीं किया जा सकता।',
      ],
    },
    {
      heading: '5. ट्रिप PIN',
      paragraphs: [
        'हर ग्राहक का एक निश्चित 4 अंकों का ट्रिप PIN होता है। यात्रा शुरू होने पर ग्राहक यह PIN ड्राइवर को बताता है और ड्राइवर इसे दर्ज करके यात्रा शुरू करता है। यात्रा की शुरुआत में अपने तय ड्राइवर के अलावा किसी को अपना PIN न बताएँ। आप अपने खाते से कभी भी PIN बदल सकते हैं।',
      ],
    },
    {
      heading: '6. भुगतान',
      bullets: [
        'ग्राहक ऑनलाइन (Razorpay के माध्यम से) या जहाँ उपलब्ध हो वहाँ ड्राइवर को नकद भुगतान कर सकते हैं।',
        'जहाँ बुकिंग के समय ऑनलाइन भुगतान उपलब्ध है, वहाँ अनुरोध करते समय पूरा किराया चुकाना होता है। भुगतान सफल होने तक ड्राइवर को अनुरोध नहीं दिखता। रिफ़ंड के लिए रद्दीकरण और रिफ़ंड नीति देखें।',
        'DriverSetu पूरी हुई यात्राओं पर ड्राइवर से प्लेटफ़ॉर्म कमीशन लेता है [कमीशन दर और उसे कौन वहन करेगा — पुष्टि होनी है]। नकद यात्राओं पर कमीशन ड्राइवर को DriverSetu का देय दिखाया जाता है [वसूली का तरीका — पुष्टि होनी है]।',
        '[GST, TDS और इनवॉइस की व्यवस्था — कर सलाहकार से पुष्टि होनी है।]',
        'हम आपके कार्ड या UPI का विवरण संग्रहित नहीं करते; भुगतान हमारे भुगतान भागीदार द्वारा संसाधित होते हैं।',
      ],
    },
    {
      heading: '7. ग्राहक की ज़िम्मेदारियाँ',
      bullets: [
        'वाहन आपका अपना या आपके वैध नियंत्रण में होना चाहिए, और वह चलने योग्य, पंजीकृत तथा वैध रूप से बीमित होना चाहिए।',
        'ड्राइवर से अन्यथा तय न हो, तो वाहन, उसके दस्तावेज़, चालान, टोल और ईंधन की ज़िम्मेदारी आपकी है।',
        'ड्राइवर के साथ सम्मानजनक व्यवहार करें और वाहन का उपयोग केवल वैध कार्यों के लिए करें।',
      ],
    },
    {
      heading: '8. ड्राइवर की ज़िम्मेदारियाँ',
      bullets: [
        'सुरक्षित ड्राइविंग करें, सभी यातायात नियमों का पालन करें और हर यात्रा में वैध लाइसेंस साथ रखें।',
        'ग्राहक के वाहन और सामान का ध्यान रखें और समय पर पहुँचें।',
        'शराब या नशे में गाड़ी न चलाएँ और वाहन का उपयोग तय यात्रा के अलावा किसी और काम के लिए न करें।',
        'सत्यापन दस्तावेज़ वैध रखें; दस्तावेज़ समाप्त होने या इन शर्तों के उल्लंघन पर DriverSetu ड्राइवर को हटा सकता है।',
      ],
    },
    {
      heading: '9. निषिद्ध व्यवहार',
      bullets: [
        'झूठी जानकारी देना या किसी और का रूप धारण करना।',
        'शुल्क से बचने के लिए बुक की गई यात्रा या भुगतान को प्लेटफ़ॉर्म से बाहर ले जाना।',
        'उत्पीड़न, भेदभाव, हिंसा या कोई भी गैरकानूनी गतिविधि।',
        'प्लेटफ़ॉर्म में हस्तक्षेप करने, उसकी नकल करने या दुरुपयोग का प्रयास।',
      ],
    },
    {
      heading: '10. समीक्षाएँ और विवाद',
      paragraphs: [
        'यात्रा के बाद ग्राहक ड्राइवर को रेटिंग और समीक्षा दे सकते हैं। समीक्षाएँ ईमानदार और वैध होनी चाहिए। यात्रा या भुगतान में समस्या हो तो कोई भी पक्ष ऐप में विवाद दर्ज कर सकता है; DriverSetu उसकी समीक्षा करके समाधान दर्ज करेगा। [विवाद की समय-सीमा और DriverSetu के निर्णयों का दायरा — पुष्टि होनी है।]',
      ],
    },
    {
      heading: '11. हमारी भूमिका और दायित्व',
      paragraphs: [
        'DriverSetu एक प्लेटफ़ॉर्म है जो ग्राहकों को ड्राइवर खोजने और बुक करने में मदद करता है। ड्राइविंग सेवा ड्राइवर द्वारा दी जाती है। कानून द्वारा अनुमत सीमा तक, DriverSetu ड्राइवरों या ग्राहकों के कार्यों/चूक, या यात्रा के दौरान हुई हानि या क्षति के लिए उत्तरदायी नहीं है। [दायित्व की सीमा, बीमा और दुर्घटना/क्षति की प्रक्रिया — वकील द्वारा समीक्षा और मसौदा होना है।]',
      ],
    },
    {
      heading: '12. निलंबन और समाप्ति',
      paragraphs: [
        'जो खाता इन शर्तों का उल्लंघन करे, धोखाधड़ी में इस्तेमाल हो या दूसरों को जोखिम में डाले, उसे हम निलंबित या बंद कर सकते हैं। आप कभी भी सेवा का उपयोग बंद कर सकते हैं।',
      ],
    },
    {
      heading: '13. शर्तों में बदलाव',
      paragraphs: [
        'हम इन शर्तों को अपडेट कर सकते हैं। नया संस्करण नई तारीख के साथ दिखेगा और बदलाव के बाद उपयोग जारी रखने का अर्थ है कि आप उसे स्वीकार करते हैं। जहाँ कानून आवश्यक करे, हम दोबारा आपकी सहमति माँगेंगे।',
      ],
    },
    {
      heading: '14. लागू कानून',
      paragraphs: [
        'ये शर्तें भारत के कानूनों द्वारा शासित हैं। [क्षेत्राधिकार वाले न्यायालय — जबलपुर, मध्य प्रदेश — पुष्टि होनी है।]',
      ],
    },
    {
      heading: '15. संपर्क और शिकायतें',
      paragraphs: [
        'शिकायत अधिकारी: {grievanceName}, {grievanceEmail}।',
        'सहायता: {supportEmail}, {supportPhone}। पंजीकृत कार्यालय: {address}।',
      ],
    },
  ],
  privacy: [
    {
      heading: '1. हम कौन हैं',
      paragraphs: [
        '{business} ({address}) DriverSetu का संचालन करता है। यह नीति बताती है कि हम कौन-सा व्यक्तिगत डेटा, क्यों एकत्र करते हैं और आपके पास क्या विकल्प हैं, जो डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 और सूचना प्रौद्योगिकी अधिनियम, 2000 सहित भारतीय कानून के अनुरूप है।',
      ],
    },
    {
      heading: '2. हम कौन-सा डेटा एकत्र करते हैं',
      bullets: [
        'खाते का विवरण: नाम, मोबाइल नंबर, ईमेल पता, पासवर्ड (केवल सुरक्षित हैश के रूप में), पसंदीदा भाषा, शहर।',
        'ग्राहक: सहेजे गए पते, वाहन (मेक/मॉडल, पंजीकरण संख्या, ट्रांसमिशन), बुकिंग की पसंद।',
        'ड्राइवर: प्रोफ़ाइल विवरण (अनुभव, भाषाएँ, क्षेत्र), उपलब्धता, और सत्यापन (KYC) दस्तावेज़ जैसे ड्राइविंग लाइसेंस और पहचान प्रमाण।',
        'यात्राएँ और भुगतान: बुकिंग, यात्रा की स्थिति, किराया, भुगतान की स्थिति और संदर्भ, रिफ़ंड, समीक्षाएँ और विवाद। हम पूरे कार्ड या UPI का विवरण संग्रहित नहीं करते।',
        'तकनीकी डेटा: IP पता, डिवाइस और ब्राउज़र की जानकारी, सत्र रिकॉर्ड और सुरक्षा लॉग। यदि आप नोटिफ़िकेशन चालू करते हैं, तो आपके ब्राउज़र का पुश-नोटिफ़िकेशन सब्सक्रिप्शन।',
      ],
    },
    {
      heading: '3. हम इसका उपयोग क्यों करते हैं',
      bullets: [
        'आपका खाता बनाने, सुरक्षित रखने और ड्राइवरों को सत्यापित करने के लिए।',
        'ग्राहकों को ड्राइवरों से जोड़ने, बुकिंग और यात्राएँ चलाने, तथा भुगतान, रिफ़ंड और कमाई संसाधित करने के लिए।',
        'OTP, सत्यापन और पासवर्ड-रीसेट संदेश, तथा बुकिंग और भुगतान की सूचनाएँ भेजने के लिए।',
        'धोखाधड़ी रोकने, विवाद सुलझाने, कानून द्वारा आवश्यक रिकॉर्ड रखने और सेवा बेहतर बनाने के लिए।',
      ],
    },
    {
      heading: '4. हम इसे किसके साथ साझा करते हैं',
      bullets: [
        'बुकिंग के दूसरे पक्ष के साथ: ड्राइवर को ग्राहक का नाम, पिकअप स्थान, वाहन और बुकिंग का विवरण दिखता है; ग्राहक को ड्राइवर की सार्वजनिक प्रोफ़ाइल और पक्की बुकिंग में यात्रा पूरी करने के लिए आवश्यक जानकारी दिखती है।',
        'प्लेटफ़ॉर्म चलाने वाले सेवा प्रदाताओं के साथ: भुगतान संसाधन (Razorpay), SMS डिलीवरी (MSG91), ईमेल डिलीवरी (Brevo या Resend), होस्टिंग और डेटाबेस प्रदाता (Vercel, Supabase)। [प्रोसेसरों की अंतिम सूची और डेटा कहाँ संग्रहित है — पुष्टि होनी है।]',
        'प्राधिकारियों के साथ, जहाँ कानून द्वारा आवश्यक हो या अधिकारों और सुरक्षा की रक्षा के लिए।',
        'हम आपका व्यक्तिगत डेटा बेचते नहीं हैं।',
      ],
    },
    {
      heading: '5. सत्यापन दस्तावेज़',
      paragraphs: [
        'ड्राइवर के KYC दस्तावेज़ केवल पहचान और पात्रता सत्यापित करने के लिए उपयोग होते हैं और केवल अधिकृत DriverSetu कर्मचारियों को दिखते हैं। [KYC दस्तावेज़ों का भंडारण स्थान, एन्क्रिप्शन और पहुँच नियंत्रण — पुष्टि होनी है।]',
      ],
    },
    {
      heading: '6. हम डेटा कितने समय रखते हैं',
      paragraphs: [
        '[खाता, यात्रा, भुगतान और KYC डेटा की अवधारण अवधि — पुष्टि होनी है।] हम रिकॉर्ड उतने समय रखते हैं जितना ऊपर बताए उद्देश्यों तथा कानूनी, कर और लेखा दायित्वों के लिए आवश्यक है।',
      ],
    },
    {
      heading: '7. सुरक्षा',
      paragraphs: [
        'हम एन्क्रिप्टेड कनेक्शन, हैश किए पासवर्ड, हस्ताक्षरित सत्र और पहुँच नियंत्रण का उपयोग करते हैं। कोई भी प्रणाली पूरी तरह सुरक्षित नहीं होती; कृपया अपना पासवर्ड और ट्रिप PIN गोपनीय रखें।',
      ],
    },
    {
      heading: '8. आपके अधिकार',
      bullets: [
        'हमारे पास आपके बारे में जो व्यक्तिगत डेटा है उसे देखना और उसे सुधारने या अपडेट करने को कहना।',
        'अपना डेटा मिटाने या खाता बंद करने को कहना, उन रिकॉर्डों को छोड़कर जो हमें कानूनन रखने होते हैं।',
        'नोटिफ़िकेशन जैसी वैकल्पिक प्रक्रिया के लिए दी गई सहमति वापस लेना।',
        'अपने अधिकारों का प्रयोग करने के लिए किसी को नामित करना, और हमसे या भारत के डेटा संरक्षण बोर्ड से शिकायत करना।',
      ],
      paragraphs: ['इन अधिकारों के लिए नीचे दिए गए शिकायत अधिकारी से संपर्क करें।'],
    },
    {
      heading: '9. कुकीज़',
      paragraphs: [
        'हम केवल आवश्यक कुकीज़ का उपयोग करते हैं, जैसे आपको साइन-इन रखने वाली सुरक्षित सत्र कुकी और भाषा की पसंद। हम विज्ञापन कुकीज़ का उपयोग नहीं करते। [यदि एनालिटिक्स जोड़ा जाए तो पुष्टि करें।]',
      ],
    },
    {
      heading: '10. बच्चे',
      paragraphs: [
        'DriverSetu 18 वर्ष से कम आयु के लोगों के लिए नहीं है, और हम जानबूझकर उनका डेटा एकत्र नहीं करते।',
      ],
    },
    {
      heading: '11. बदलाव और संपर्क',
      paragraphs: [
        'हम इस नीति को अपडेट कर सकते हैं और ऐसा करने पर ऊपर की तारीख बदल देंगे।',
        'शिकायत अधिकारी: {grievanceName}, {grievanceEmail}। सहायता: {supportEmail}, {supportPhone}। पंजीकृत कार्यालय: {address}।',
      ],
    },
  ],
  cancellation: [
    {
      heading: '1. सारांश',
      bullets: [
        'यात्रा शुरू होने से पहले आप बुकिंग निःशुल्क रद्द कर सकते हैं।',
        'यदि ड्राइवर आपका अनुरोध अस्वीकार करता है, तो आपको पूरा रिफ़ंड मिलता है।',
        'यदि आपने बुकिंग के समय ऑनलाइन भुगतान किया और बुकिंग अस्वीकार, रद्द या बिना स्वीकृति के समाप्त हो जाती है, तो पूरी राशि मूल भुगतान माध्यम में लौटा दी जाती है।',
        'नकद बुकिंग में लौटाने के लिए कुछ नहीं होता, क्योंकि पहले से कोई राशि नहीं ली जाती।',
      ],
    },
    {
      heading: '2. बुकिंग रद्द करना (ग्राहक)',
      paragraphs: [
        'बुकिंग के अनुरोधित या स्वीकृत रहने तक आप "मेरी बुकिंग" से उसे रद्द कर सकते हैं। अभी कोई रद्दीकरण शुल्क नहीं है। [शुरू होने के समय के करीब कोई रद्दीकरण शुल्क या सीमा — पुष्टि होनी है।]',
      ],
    },
    {
      heading: '3. ड्राइवर अस्वीकार करे या जवाब न दे',
      paragraphs: [
        'यदि ड्राइवर अस्वीकार करता है, तो बुकिंग बंद हो जाती है और ऑनलाइन भुगतान पूरा लौटा दिया जाता है। जिस भुगतान किए गए अनुरोध पर ड्राइवर जवाब नहीं देता, वह आपके रद्द करने तक खुला रहता है, और तब आपको पूरा रिफ़ंड मिलता है। [बिना उत्तर वाले भुगतान किए अनुरोधों की स्वचालित समाप्ति — पुष्टि होनी है।]',
      ],
    },
    {
      heading: '4. बिना भुगतान वाली ऑनलाइन बुकिंग',
      paragraphs: [
        'जब आप बुकिंग के समय ऑनलाइन भुगतान चुनते हैं, तो अनुरोध भुगतान के बाद ही ड्राइवर तक पहुँचता है। 30 मिनट में भुगतान न होने पर अनुरोध अपने-आप रद्द हो जाता है। यदि बुकिंग बंद होने के बाद भुगतान आता है, तो उसे लौटा दिया जाता है।',
      ],
    },
    {
      heading: '5. रिफ़ंड कैसे मिलता है',
      paragraphs: [
        'रिफ़ंड हमारे भुगतान भागीदार के माध्यम से मूल भुगतान माध्यम में वापस जाता है। [रिफ़ंड प्रक्रिया का समय — जैसे आपके बैंक के अनुसार 5–7 कार्य दिवस — पुष्टि होनी है।] यदि रिफ़ंड का प्रयास विफल होता है, तो हम उसे अपने-आप दोबारा करते हैं।',
      ],
    },
    {
      heading: '6. यात्रा शुरू होने के बाद',
      paragraphs: [
        '[यात्रा शुरू होने के बाद रिफ़ंड, अधूरी यात्रा, ड्राइवर के न आने, ग्राहक के न आने और प्रतीक्षा समय के नियम — पुष्टि होनी है।] यात्रा में कुछ गड़बड़ हुई हो तो अपनी यात्रा के पेज से विवाद दर्ज करें; DriverSetu उसकी समीक्षा करेगा।',
      ],
    },
    {
      heading: '7. संपर्क',
      paragraphs: [
        'रिफ़ंड संबंधी प्रश्न: {supportEmail}, {supportPhone}। शिकायत अधिकारी: {grievanceName}, {grievanceEmail}।',
      ],
    },
  ],
};

export function getLegalSections(
  kind: LegalDocKind,
  locale: string
): { sections: LegalSection[]; lang: 'en' | 'hi' } {
  return locale === 'hi' ? { sections: HI[kind], lang: 'hi' } : { sections: EN[kind], lang: 'en' };
}
