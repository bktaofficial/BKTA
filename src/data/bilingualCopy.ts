export type AppLang = 'en' | 'ur';

export const BILINGUAL_COPY = {
  en: {
    dir: 'ltr' as const,
    nav: {
      home: 'Home',
      services: 'Services',
      casting: 'Casting',
      production: 'Productions',
      updates: 'Updates',
      register: 'Register Artist',
      login: 'Portal Login',
    },
    hero: {
      eyebrow: 'KARACHI · EST. 2022 · ROYAL CASTING NETWORK',
      title: 'Where verified talent meets Pakistan’s premier productions.',
      subtitle:
        'Connecting actors, character artists, models, child artists and ensemble performers with leading drama production houses, channels and advertising agencies across Pakistan.',
      ctaPrimary: 'Register as an Artist',
      ctaSecondary: 'Explore Casting Opportunities',
      ctaHire: 'Hire Screened Talent',
    },
    pricingNotice:
      'Registration Fee: PKR 2,500 standard per artist — New Year Special Offer: PKR 1,250 valid through January 15, 2027 (automatically switches to PKR 2,500 on January 16, 2027).',
    referralNotice:
      'Refer & Earn: Share your BKTA ID as a Referral Code and earn PKR 100 in your ledger once Accounts Desk confirms the referred artist’s registration fee.',
    disclaimer:
      'Official Notice: Registration and Experience certificate fees strictly cover digital database listing, studio screening and administrative verification at Bushra Khan Talent Agency (BKTA). Payment does not guarantee casting, selection, or paid roles. BKTA never charges artists for role selection.',
    footer: {
      about: 'About Us',
      faq: 'FAQ',
      verify: 'Verify ID / QR',
      contact: 'Contact Us',
      refund: 'Refund Policy',
      terms: 'Terms & Conditions',
      privacy: 'Privacy Policy',
      copyright: '© Bushra Khan Talent Agency (BKTA), Karachi. Rights Reserved 2026-27',
    },
  },
  ur: {
    dir: 'rtl' as const,
    nav: {
      home: 'ہوم',
      services: 'سروسز',
      casting: 'کاسٹنگ',
      production: 'پروڈکشن ہاؤسز',
      updates: 'اپ ڈیٹس',
      register: 'آرٹسٹ رجسٹریشن',
      login: 'پورٹل لاگ ان',
    },
    hero: {
      eyebrow: 'کراچی · 2022 سے · مستند کاسٹنگ نیٹ ورک',
      title: 'مستند ٹیلنٹ اور پاکستان کے صفِ اول کے پروڈکشن ہاؤسز کا سنگم۔',
      subtitle:
        'اداکاروں، کریکٹر آرٹسٹس، ماڈلز، چائلڈ آرٹسٹس اور انسمبل پرفارمرز کو پاکستان کے نمایاں ڈرامہ پروڈکشن ہاؤسز، ٹی وی چینلز اور اشتہاری ایجنسیوں سے منسلک کرنے کا معتبر پلیٹ فارم۔',
      ctaPrimary: 'آرٹسٹ رجسٹریشن کروائیں',
      ctaSecondary: 'کاسٹنگ کے مواقع دیکھیں',
      ctaHire: 'ٹیلنٹ ہائر کریں',
    },
    pricingNotice:
      'رجسٹریشن فیس: معیاری فیس 2,500 روپے فی فرد — نیو ایئر اسپیشل آفر: 15 جنوری 2027 تک 1,250 روپے (16 جنوری 2027 سے خودکار طور پر 2,500 روپے لاگو ہوگی)۔',
    referralNotice:
      'ریفر اینڈ ارن: اپنی BKTA آئی ڈی بطور ریفرل کوڈ شیئر کریں اور متعلقہ فنکار کی رجسٹریشن فیس کی اکاؤنٹس تصدیق کے بعد اپنے لیجر میں 100 روپے کمیشن حاصل کریں۔',
    disclaimer:
      'اہم اعلان: رجسٹریشن اور سرٹیفکیٹ فیس بشریٰ خان ٹیلنٹ ایجنسی (BKTA) کے ڈیجیٹل ڈیٹا بیس اندراج، اسٹوڈیو اسکریننگ اور دفتری تصدیق کے لیے ہے۔ یہ فیس کسی ڈرامے، فلم یا اشتہار میں کام یا سلیکشن کی ضمانت نہیں دیتی۔ BKTA کسی بھی کردار کے بدلے فنکاروں سے کوئی رقم طلب نہیں کرتا۔',
    footer: {
      about: 'ہمارے بارے میں',
      faq: 'عمومی سوالات (FAQ)',
      verify: 'آئی ڈی / کیو آر تصدیق',
      contact: 'رابطہ کریں',
      refund: 'ریفنڈ پالیسی',
      terms: 'شرائط و ضوابط',
      privacy: 'پرائیویسی پالیسی',
      copyright: '© Bushra Khan Talent Agency (BKTA), Karachi. Rights Reserved 2026-27',
    },
  },
} as const;
