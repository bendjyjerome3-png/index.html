import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';

const SUPABASE_URL = 'https://hjxbhjbjrctpmblcnagu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_qmcjVRRm9QBok6OgZC7wCA_r4zD7wHK';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Ranplase sa a ak fonksyon ki deja jwenn itilizatè ki konekte a sou sit ou a
function getCurrentUser() {
  const saved = JSON.parse(localStorage.getItem('jbw_current_user') || 'null');
  return saved || {
    email: 'visiteur@jbworld.local',
    full_name: 'Vizitè JB-WORLD'
  };
}

// 1. Pibliye yon mesaj nan Bouk la
export async function pibliyeBouk(contentText) {
  const user = getCurrentUser();
  const cleanText = (contentText || '').trim();
  if (!cleanText) return { error: 'Ekri yon bagay anvan w pibliye.' };

  const { data, error } = await supabase
    .from('jbw_posts')
    .insert({
      author_email: user.email,
      author_name: user.full_name,
      category: 'bouk',
      content_text: cleanText
    })
    .select()
    .single();

  return { data, error };
}

// 2. Pibliye yon mizik (avèk fichye odyo opsyonèl)
export async function pibliyeMizik(title, audioFile) {
  const user = getCurrentUser();
  const cleanTitle = (title || '').trim();
  if (!cleanTitle) return { error: 'Mete tit mizik la.' };

  let audioUrl = null;

  if (audioFile) {
    const ext = audioFile.name.split('.').pop() || 'mp3';
    const filePath = `tracks/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('jbw-audio')
      .upload(filePath, audioFile, { cacheControl: '3600', upsert: false });

    if (uploadError) return { error: uploadError.message };

    const { data: pubData } = supabase.storage
      .from('jbw-audio')
      .getPublicUrl(filePath);

    audioUrl = pubData.publicUrl;
  }

  const { data, error } = await supabase
    .from('jbw_posts')
    .insert({
      author_email: user.email,
      author_name: user.full_name,
      category: 'mizik',
      title: cleanTitle,
      audio_url: audioUrl
    })
    .select()
    .single();

  return { data, error };
}

// 3. Reyaji sou yon piblikasyon (peze kout = toggle ❤️, kenbe 2s = chwazi lòt emoji)
export async function toggleReaction(postId, emoji = '❤️') {
  const user = getCurrentUser();

  const { data: existing } = await supabase
    .from('jbw_post_reactions')
    .select('id, emoji')
    .eq('post_id', postId)
    .eq('user_email', user.email)
    .maybeSingle();

  if (existing && existing.emoji === emoji) {
    return await supabase
      .from('jbw_post_reactions')
      .delete()
      .eq('id', existing.id);
  }

  return await supabase
    .from('jbw_post_reactions')
    .upsert(
      { post_id: postId, user_email: user.email, emoji },
      { onConflict: 'post_id,user_email' }
    );
}

// 4. Ajoute yon kòmantè
export async function ajouteKomante(postId, commentText) {
  const user = getCurrentUser();
  const cleanComment = (commentText || '').trim();
  if (!cleanComment) return;

  return await supabase
    .from('jbw_post_comments')
    .insert({
      post_id: postId,
      author_email: user.email,
      author_name: user.full_name,
      comment_text: cleanComment
    });
}

// 5. Pataje piblikasyon an tankou Facebook
export async function patajePost(post) {
  const shareUrl = `${window.location.origin}${window.location.pathname}?post=${post.id}`;
  const shareText = post.category === 'mizik'
    ? `Koute "${post.title}" sou JB-WORLD — ${post.author_name}`
    : `${post.author_name} sou JB-WORLD: "${post.content_text || ''}"`;

  if (navigator.share) {
    try {
      await navigator.share({
        title: 'JB-WORLD',
        text: shareText,
        url: shareUrl
      });
      return { shared: true };
    } catch (_) {
      // Itilizatè a ka fèmen bwat pataj la
    }
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
  }
  alert('Lyen piblikasyon an kopye! Ou ka kole l sou Facebook, WhatsApp oswa nenpòt kote.');
  return { copied: true };
}

// 6. Chaje tout done + koute chanjman an tan reyèl (Realtime)
export async function chajeAkAbone(category, onUpdate) {
  async function refreshAll() {
    const { data: posts } = await supabase
      .from('jbw_posts')
      .select('*')
      .eq('category', category)
      .order('created_at', { ascending: false });

    const postIds = (posts || []).map(p => p.id);
    let reactions = [];
    let comments = [];

    if (postIds.length > 0) {
      const [rxRes, cmRes] = await Promise.all([
        supabase.from('jbw_post_reactions').select('*').in('post_id', postIds),
        supabase.from('jbw_post_comments').select('*').in('post_id', postIds).order('created_at', { ascending: true })
      ]);
      reactions = rxRes.data || [];
      comments = cmRes.data || [];
    }

    onUpdate({ posts: posts || [], reactions, comments });
  }

  await refreshAll();

  const channel = supabase
    .channel(`jbw-feed-${category}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'jbw_posts' }, refreshAll)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'jbw_post_reactions' }, refreshAll)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'jbw_post_comments' }, refreshAll)
    .subscribe();

  return () => supabase.removeChannel(channel);
}
