// Supabase 프로젝트의 Project URL과 anon public key를 입력하세요. service_role 키는 절대 넣지 마세요.
window.DUBU_SUPABASE_URL = window.DUBU_SUPABASE_URL || 'https://susfxvtsampovqaqdaeh.supabase.co';
window.DUBU_SUPABASE_ANON_KEY = window.DUBU_SUPABASE_ANON_KEY || 'sb_publishable_SdKJ4L_jxXVNXxqdz9hZuA_ak7Phb_S';
window.dubuDb = (window.supabase && !window.DUBU_SUPABASE_URL.includes('YOUR-PROJECT') && !window.DUBU_SUPABASE_ANON_KEY.includes('YOUR_'))
 ? window.supabase.createClient(window.DUBU_SUPABASE_URL, window.DUBU_SUPABASE_ANON_KEY) : null;
