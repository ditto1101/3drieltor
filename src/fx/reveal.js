// Elements with .fade-up appear once, when they come into view.
export function reveal(root) {
  const io = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }, { rootMargin: '0px 0px -8% 0px' });
  for (const el of root.querySelectorAll('.fade-up:not(.in)')) io.observe(el);
  return () => io.disconnect();
}
