import 'forms.dart';

const _names = {
  'PKR': 'Pakistani rupee', 'AUD': 'Australian dollar', 'USD': 'US dollar', 'EUR': 'Euro', 'GBP': 'British pound', //
  'AED': 'UAE dirham', 'SAR': 'Saudi riyal', 'INR': 'Indian rupee', 'CAD': 'Canadian dollar', 'NZD': 'New Zealand dollar',
  'BDT': 'Bangladeshi taka', 'BHD': 'Bahraini dinar', 'BRL': 'Brazilian real', 'CHF': 'Swiss franc', 'CNY': 'Chinese yuan', 'CZK': 'Czech koruna', 'DKK': 'Danish krone', 'EGP': 'Egyptian pound',
  'HKD': 'Hong Kong dollar', 'HUF': 'Hungarian forint', 'IDR': 'Indonesian rupiah', 'JPY': 'Japanese yen', 'KES': 'Kenyan shilling', 'KRW': 'South Korean won', 'KWD': 'Kuwaiti dinar', 'LKR': 'Sri Lankan rupee',
  'MXN': 'Mexican peso', 'MYR': 'Malaysian ringgit', 'NGN': 'Nigerian naira', 'NOK': 'Norwegian krone', 'NPR': 'Nepalese rupee', 'OMR': 'Omani rial', 'PHP': 'Philippine peso', 'PLN': 'Polish zloty',
  'QAR': 'Qatari riyal', 'RON': 'Romanian leu', 'SEK': 'Swedish krona', 'SGD': 'Singapore dollar', 'THB': 'Thai baht', 'TRY': 'Turkish lira', 'VND': 'Vietnamese dong', 'ZAR': 'South African rand',
};

final currencyOptions = [for (final MapEntry(key: code, value: name) in _names.entries) option(code, '$code · $name')];
