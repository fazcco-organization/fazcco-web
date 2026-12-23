import { useEffect, useId, useRef, useState } from 'react'

const products = [
  { id: 'rice-water-toner', name: 'Rice Water Toner', size: '100 ml', type: 'Daily essentials', step: 'Tone', price: 499, pack: 'box', tint: '#e5d6bb', copy: 'A refreshing toner with rice water. Make it the step between cleansing and moisturizing.' },
  { id: 'retinol-night-cream', name: 'Retinol Night Cream', size: '50 g', type: 'Treatments', step: 'Night care', price: 799, pack: 'creamBox', tint: '#e3ccb4', copy: 'An evening cream with retinol and hyaluronic acid. Follow the directions on the packaging when introducing retinol to your routine.' },
  { id: 'vitamin-c-sheet-mask', name: 'Vitamin C Brightening Face Sheet Mask', size: '25 ml · 1 sheet', type: 'Treatments', step: 'Mask', price: 199, pack: 'sachet', tint: '#ebd9aa', copy: 'A single-use sheet mask with vitamin C, hyaluronic acid, and niacinamide.' },
  { id: 'moisturizer', name: 'Moisturizer', size: '50 g', type: 'Daily essentials', step: 'Moisturize', price: 549, pack: 'jar', tint: '#ddc7b3', copy: 'A daily face moisturizer to follow your cleansing and toning steps.' },
  { id: 'face-wash', name: 'Face Wash', size: '100 ml', type: 'Daily essentials', step: 'Cleanse', price: 449, pack: 'pump', tint: '#ddd5c3', copy: 'Start your morning or evening ritual with a clean face.' },
  { id: 'sunscreen-moisturizer', name: 'Sunscreen Moisturizer', size: '100 ml', type: 'Daily essentials', step: 'Day care', price: 649, pack: 'pump', tint: '#e6d4bf', copy: 'A sunscreen moisturizer for the last step of your morning skincare routine. Follow the directions on the label.' },
  { id: 'serum', name: 'Serum', size: '30 ml', type: 'Treatments', step: 'Treat', price: 699, pack: 'dropper', tint: '#e2cdbf', copy: 'A facial serum to use after cleansing and before moisturizing, as directed on the label.' },
  { id: 'lip-gel', name: 'Lip Gel', size: '15 g', type: 'Treatments', step: 'Lip care', price: 299, pack: 'jar', tint: '#e5d5c4', copy: 'A lip gel for whenever you want to give your lips a little extra care.' },
]

type Product = typeof products[number]
type IconName = 'bag' | 'arrow' | 'diagonal' | 'close' | 'menu' | 'plus' | 'minus' | 'back'
const icons: Record<IconName, React.ReactNode> = {
  bag: <><path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/></>,
  arrow: <path d="M3 12h17m-6-6 6 6-6 6"/>,
  diagonal: <path d="M6 18 18 6M7 6h11v11"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  menu: <path d="M4 8h16M4 16h16"/>,
  plus: <path d="M5 12h14m-7-7v14"/>,
  minus: <path d="M5 12h14"/>,
  back: <path d="M20 12H4m6-6-6 6 6 6"/>,
}
const wing = 'M49 46C49 23 15 5 4 7c-6 1 8 31 26 32-17 3-7 25 7 23 8-1 12-8 12-16Z'
const money = (value: number) => '₹' + value.toLocaleString('en-IN')
const button = 'inline-flex min-h-12 items-center justify-center gap-3 px-6 py-3 text-sm font-semibold transition-colors'
const solid = `${button} bg-olive text-white hover:bg-ink`
const outline = `${button} border border-olive/35 hover:bg-olive hover:text-white`
const eyebrow = 'text-sm font-semibold uppercase tracking-[.2em]'
const frame = 'mx-auto w-full max-w-[1440px] px-5 sm:px-10 lg:px-[6%]'
const categories = ['All skincare', 'Daily essentials', 'Treatments']
const productHref = (p: Product) => `#product/${p.id}`
const editorialInset = 'px-[8.3%] max-sm:px-5'
const editorialHeading = 'text-[clamp(1.8rem,3.6vw,3.5rem)] font-medium leading-[.98] tracking-[-.055em]'
const editorialButton = `${button} rounded-full bg-olive text-white hover:bg-[#292e21]`
const links = [{ href: '#story', label: 'About us' }, { href: '#catalog', label: 'Catalog' }, { href: '#routine', label: 'Skincare' }, { href: '#ingredients', label: 'Ingredients' }, { href: '#collection', label: 'Recommended' }]
const routineTiles = [
  { name: 'Cleanse', image: 'wash-editorial', product: products[4] },
  { name: 'Tone', image: 'serum-editorial', product: products[0] },
  { name: 'Moisturize', image: 'ritual', product: products[3] },
  { name: 'Night care', image: 'range-editorial', product: products[1] },
]

function Icon({ name, className = 'size-5' }: { name: IconName; className?: string }) {
  return <svg className={className} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

function Butterfly({ className }: { className?: string }) {
  return <svg className={className} aria-hidden="true" viewBox="0 0 100 68" fill="currentColor"><path d={wing}/><path d={wing} transform="translate(100 0) scale(-1 1)"/></svg>
}

function Image({ src, alt, className, priority }: { src: string; alt: string; className: string; priority?: boolean }) {
  const [failed, setFailed] = useState(false)
  return failed ? <div aria-label={alt || 'Decorative image unavailable'} className={`${className} grid place-items-center bg-[#695640] text-paper`}><Butterfly className="w-16"/></div> :
    <img src={src} alt={alt} className={className} loading={priority ? 'eager' : 'lazy'} onError={() => setFailed(true)}/>
}

function ProductArt({ p }: { p: Product }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const fill = (name: string) => `url(#${id}${name})`
  const box = p.pack === 'box' || p.pack === 'creamBox'
  const jar = p.pack === 'jar'
  const pouch = p.pack === 'sachet'
  const dropper = p.pack === 'dropper'
  const label = p.id === 'vitamin-c-sheet-mask' ? ['Vitamin C', 'Brightening Sheet Mask'] : p.name === 'Retinol Night Cream' ? ['Retinol', 'Night Cream'] : p.name === 'Sunscreen Moisturizer' ? ['Sunscreen', 'Moisturizer'] : [p.name]
  const y = jar ? 162 : pouch ? 117 : box ? 116 : dropper ? 155 : 133
  return <svg viewBox="0 0 320 290" role="img" aria-label={`${p.name} packaging illustration`} className="h-auto w-full">
    <defs>
      <linearGradient id={`${id}bg`} x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#fbf5e8"/><stop offset="1" stopColor={p.tint}/></linearGradient>
      <linearGradient id={`${id}gold`}><stop stopColor="#94601d"/><stop offset=".2" stopColor="#f4d790"/><stop offset=".43" stopColor="#b07824"/><stop offset=".66" stopColor="#f6de9c"/><stop offset="1" stopColor="#86571a"/></linearGradient>
      <linearGradient id={`${id}glass`}><stop stopColor="#d1baa0"/><stop offset=".17" stopColor="#fcf6e9"/><stop offset=".68" stopColor="#f3e8d8"/><stop offset="1" stopColor="#ccb399"/></linearGradient>
      <filter id={`${id}blur`}><feGaussianBlur stdDeviation="8"/></filter>
    </defs>
    <rect width="320" height="290" fill={fill('bg')}/>
    <path d="M0 246 320 151v139H0Z" fill="#fff" opacity=".22"/>
    <ellipse cx="174" cy="240" rx={jar || pouch ? 91 : 66} ry="13" fill="#6f5036" opacity=".33" filter={fill('blur')}/>
    {box ? <g>
      <path d={p.pack === 'creamBox' ? 'M70 92 103 81 243 88 245 228 98 238 70 220Z' : 'M100 60 132 48 219 54 220 229 130 240 100 225Z'} fill="#cfb89c"/>
      <path d={p.pack === 'creamBox' ? 'M103 81 243 88 245 228 98 238Z' : 'M132 48 219 54 220 229 130 240Z'} fill="#faf3e6"/>
      <path d={p.pack === 'creamBox' ? 'M176 85 243 88 245 169Q228 105 176 85M98 209q36 19 76 23l-76 6Z' : 'M167 50 219 54 220 113Q203 67 167 50M130 207q31 19 70 25l-70 8Z'} fill={fill('gold')}/>
    </g> : pouch ? <g><rect x="94" y="49" width="132" height="189" rx="7" fill={fill('glass')}/><rect x="101" y="56" width="118" height="174" rx="3" fill="#fff9ed" stroke="#dfceb6"/><path d="M101 182q54 22 118-4v52H101Z" fill={fill('gold')}/></g> :
    jar ? <g><rect x="82" y="134" width="156" height="104" rx="19" fill={fill('glass')}/><rect x="80" y="122" width="160" height="35" rx="7" fill={fill('gold')}/><ellipse cx="160" cy="124" rx="78" ry="5" fill="#ecd194"/></g> :
    <g>
      <rect x={dropper ? 117 : 113} y={dropper ? 121 : 97} width={dropper ? 86 : 94} height={dropper ? 116 : 140} rx="13" fill={fill('glass')}/>
      <rect x={dropper ? 123 : 119} y={dropper ? 100 : 78} width={dropper ? 74 : 82} height="24" rx="3" fill={fill('gold')}/>
      {dropper ? <path d="M141 100V76c0-23 38-23 38 0v24Z" fill="#fff9eb"/> : <><rect x="145" y="48" width="30" height="30" fill="#f8efdf"/><path d="M144 62V48h44v8h-28v6Z" fill="#fbf6ea"/><rect x="118" y="39" width="84" height="47" rx="6" fill="#fff" fillOpacity=".24" stroke="#fff8ea" strokeWidth="2"/></>}
    </g>}
    <g transform={`translate(${p.pack === 'box' ? 175 : p.pack === 'creamBox' ? 171 : 160} ${y})`} textAnchor="middle">
      <g transform="translate(-11 -12) scale(.22)" fill="#9a661d"><path d={wing}/><path d={wing} transform="translate(100 0) scale(-1 1)"/></g>
      <text y="18" fontFamily="Georgia,serif" fontSize="15" fill="#2b241c">FAZCCO</text>
      {label.map((line, i) => <text key={line} y={36 + 12 * i} fontFamily="Georgia,serif" fontSize="9.5" fill="#4b351c">{line}</text>)}
      <path d={`M-15 ${43 + 12 * (label.length - 1)}h30`} stroke="#ac7831" strokeWidth=".7"/>
    </g>
  </svg>
}

function ProductCard({ p, add }: { p: Product; add: (id: string) => void }) {
  return <article className="group flex min-w-0 flex-col">
    <a href={productHref(p)} className="relative block overflow-hidden bg-[#e8d9c6]">
      <div className="motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.04]"><ProductArt p={p}/></div>
      <span className="absolute left-3 top-3 bg-paper px-2.5 py-1 text-xs font-semibold uppercase tracking-widest">{p.step}</span>
      <span className="absolute bottom-3 right-3 grid size-11 place-items-center rounded-full bg-paper" aria-hidden="true"><Icon name="diagonal"/></span>
    </a>
    <div className="flex flex-1 flex-col pt-4">
      <a href={productHref(p)} className="min-h-11 font-display text-xl leading-tight hover:underline">{p.name}</a>
      <div className="my-2 flex justify-between gap-2 text-sm"><span>{p.size}</span><span className="font-semibold">{money(p.price)}</span></div>
      <button onClick={() => add(p.id)} className={`${outline} mt-auto w-full px-2`} aria-label={`Add ${p.name} to bag`}>Add to bag <Icon name="plus" className="size-4"/></button>
    </div>
  </article>
}

function EditorialHome({ add }: { add: (id: string) => void }) {
  const shelf = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: false })

  function checkShelf() {
    const el = shelf.current
    if (el) setEdges({ start: el.scrollLeft < 2, end: el.scrollWidth - el.scrollLeft - el.clientWidth < 2 })
  }

  function moveShelf(direction: number) {
    const el = shelf.current
    const item = el?.firstElementChild
    if (!el || !item) return
    el.scrollBy({ left: direction * (item.getBoundingClientRect().width + 12), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }

  return <>
    <section aria-labelledby="hero-title" className="relative isolate aspect-[8/5] min-h-[285px] overflow-hidden bg-[#75523e] max-sm:aspect-[1.1]">
      <Image src="/images/eye.webp" alt="" priority className="absolute inset-0 -z-20 h-full w-full object-cover object-[center_43%]"/>
      <h1 id="hero-title" className="absolute inset-x-[1.7%] bottom-[-1.5%] text-[#f5f1e9]">
        <span className="sr-only">FAZCCO</span>
        <svg aria-hidden="true" viewBox="0 0 1160 370" className="block w-full overflow-visible font-editorial" fill="currentColor"><text x="0" y="317" fontSize="400" textLength="1160" lengthAdjust="spacingAndGlyphs">fazcco</text></svg>
      </h1>
    </section>

    <section id="story" className={`${editorialInset} grid items-center gap-6 py-9 sm:grid-cols-[.88fr_1.12fr] sm:gap-0 sm:py-[4%]`}>
      <div className="relative z-[1] sm:pr-3">
        <h2 className={`${editorialHeading} max-w-[12ch]`}>A new philosophy of everyday skin care</h2>
        <div className="mb-5 mt-5 max-w-[35ch] space-y-2 text-sm leading-[1.45] lg:text-base">
          <p>FAZCCO is about conscious simplicity: a collection of essentials for the steps you come back to every day.</p>
          <p>Build a routine that fits your skin and the time you have.</p>
        </div>
        <a href="#routine" className={editorialButton}>Discover the ritual</a>
      </div>
      <Image src="/images/open.webp" alt="Open FAZCCO moisturizer jar with its gold lid suspended above it" className="aspect-[1.16] w-full object-cover object-[center_57%] sm:aspect-[1.12]"/>
    </section>

    <section aria-labelledby="care-title" className={`${editorialInset} grid grid-cols-2 gap-3 pb-12 sm:grid-cols-3 sm:gap-[2%] sm:pb-[8%]`}>
      <a href={productHref(products[6])} className="block overflow-hidden"><Image src="/images/serum-editorial.webp" alt="Explore FAZCCO Serum" className="aspect-[.76] h-full w-full object-cover"/></a>
      <a href={productHref(products[4])} className="block overflow-hidden"><Image src="/images/wash-editorial.webp" alt="Explore FAZCCO Face Wash" className="aspect-[.76] h-full w-full object-cover"/></a>
      <div className="col-span-2 flex flex-col gap-4 sm:col-span-1">
        <h2 id="care-title" className={`${editorialHeading} max-w-[10ch]`}>Pure care by nature</h2>
        <p className="max-w-[36ch] text-sm leading-[1.45] lg:text-base">From a fresh cleanse to a final touch of moisture, these are the small steps that make up a daily skincare ritual.</p>
        <Image src="/images/range-editorial.webp" alt="FAZCCO skincare jars and bottles arranged on stone" className="mt-auto aspect-[2.15] w-full object-cover"/>
      </div>
    </section>

    <section aria-labelledby="range-title" className={`${editorialInset} relative isolate grid grid-cols-2 items-start gap-x-5 gap-y-7 overflow-hidden pb-14 pt-2 sm:pb-[10%]`}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-[4.5%] top-1/2 -z-10 -translate-y-1/2 text-[#a0a58f]">
        <svg viewBox="0 0 1080 345" className="block w-full font-editorial" fill="currentColor"><text x="0" y="288" fontSize="400" textLength="1080" lengthAdjust="spacingAndGlyphs">new</text></svg>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <h2 id="range-title" className={`${editorialHeading} max-w-[12ch]`}>All-in-one skincare routine</h2>
        <p className="mt-3 max-w-[32ch] text-sm leading-[1.45] lg:text-base">The essentials for day and night, brought together in one collection.</p>
      </div>
      <Image src="/images/routine-editorial.webp" alt="Three skincare bottles in ivory, beige, and muted olive" className="col-span-2 aspect-[1.93] w-full object-cover sm:col-span-1 sm:w-[86%]"/>
      <Image src="/images/range-editorial.webp" alt="A line of FAZCCO skincare essentials" className="col-span-2 aspect-[1.85] w-full object-cover sm:col-span-1 sm:mt-[19%] sm:translate-x-[17%]"/>
      <div className="col-span-2 self-end sm:col-span-1 sm:ml-[19%]">
        <p className="mb-4 max-w-[35ch] text-sm leading-[1.45] lg:text-base">Choose the steps your routine needs, from Face Wash and Rice Water Toner to moisturizer, masks, and evening care.</p>
        <a href="#catalog" className={`${button} rounded-full border border-olive/60 hover:bg-olive hover:text-white`}>View catalog</a>
      </div>
    </section>

    <section id="ingredients" className={`${editorialInset} relative isolate grid items-center gap-6 overflow-hidden bg-[#633c29] py-8 text-[#fffaf0] sm:grid-cols-2 sm:gap-[4%] sm:py-[4%]`}>
      <Image src="/images/eye.webp" alt="" className="absolute inset-0 -z-20 h-full w-full scale-x-[-1] object-cover object-[center_44%]"/>
      <div className="absolute inset-0 -z-10 bg-[#311a10]/55"/>
      <div className="relative">
        <Image src="/images/ritual.webp" alt="FAZCCO moisturizer with a dab of cream beside it" className="aspect-square w-full object-cover"/>
        <span className="absolute right-3 top-3 rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:right-[7%] sm:top-[6%]">Hyaluronic acid</span>
        <span className="absolute left-3 top-[32%] rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:left-[5%]">Vitamin C</span>
        <span className="absolute bottom-[14%] left-3 rounded-full bg-olive px-3 py-1.5 text-xs font-semibold text-white sm:left-[5%]">Niacinamide</span>
      </div>
      <div>
        <h2 className={`${editorialHeading} max-w-[11ch]`}>The anatomy of everyday care</h2>
        <p className="mb-5 mt-4 max-w-[38ch] text-sm leading-[1.45] lg:text-base">Look for retinol and hyaluronic acid in our Night Cream, and vitamin C, hyaluronic acid, and niacinamide in our Brightening Face Sheet Mask.</p>
        <a href={productHref(products[2])} className={`${button} rounded-full bg-[#eeebe4] text-olive hover:bg-white`}>Explore the sheet mask</a>
      </div>
    </section>

    <section id="routine" className={`${editorialInset} pb-14 pt-10 sm:pb-[10%] sm:pt-[8%]`}>
      <h2 className="-mx-[7%] mb-9 font-editorial text-[clamp(2.6rem,10vw,9rem)] leading-[.82] tracking-[-.09em] text-[#626b55] sm:mb-[11%]">
        <span className="flex items-center justify-end gap-[2%]"><Image src="/images/ritual.webp" alt="" className="hidden aspect-[2.8] w-[27%] object-cover sm:block"/><span className="whitespace-nowrap">Gentle care.</span></span>
        <span className="mt-2 flex items-center gap-[2%]"><span className="whitespace-nowrap">Real balance.</span><Image src="/images/eye.webp" alt="" className="hidden aspect-square w-[10%] object-cover sm:block"/><Image src="/images/hero.webp" alt="" className="hidden aspect-square w-[10%] object-cover object-right sm:block"/></span>
      </h2>
      <div className="grid grid-cols-2 items-center gap-3 sm:grid-cols-3 sm:gap-[2%]">
        <h3 className={`${editorialHeading} col-span-2 max-w-[12ch] sm:col-span-1`}>A step-by-step skincare ritual</h3>
        {routineTiles.map(tile => <a href={productHref(tile.product)} key={tile.name} className="group relative flex aspect-[1.47] min-h-24 items-end overflow-hidden bg-[#ded2be] p-1.5">
          <Image src={`/images/${tile.image}.webp`} alt="" className="absolute inset-0 h-full w-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105"/>
          <span className="relative flex min-h-11 w-full items-center justify-between gap-1 bg-[#eeebe4]/95 px-3 text-sm font-medium">{tile.name}<Icon name="diagonal" className="size-4 shrink-0"/></span>
        </a>)}
        <div className="col-span-2 py-1 sm:col-span-1">
          <p className="mb-4 max-w-[34ch] text-sm leading-[1.45] lg:text-base">Start with the basics or add a targeted step. Explore all eight products to find what fits your routine.</p>
          <a href="#catalog" className={editorialButton}>View full catalog</a>
        </div>
      </div>
    </section>

    <section id="collection" aria-labelledby="recommended-title" className="pb-14 pl-[8.3%] max-sm:pl-0 sm:pb-[13%]">
      <div className="relative isolate overflow-hidden bg-[#62452e] py-7 text-[#fffaf0] sm:py-[5%]">
        <Image src="/images/hero.webp" alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-[right_55%]"/>
        <div className="absolute inset-0 -z-10 bg-[#2e2015]/55"/>
        <div className="mb-4 flex items-start justify-between gap-2 pl-5 pr-[8%] sm:px-[3%]">
          <h2 id="recommended-title" className={`${editorialHeading} max-w-[12ch]`}>Recommended products</h2>
          <div className="flex shrink-0 gap-2">
            <button type="button" aria-controls="recommended-shelf" aria-label="Previous recommended products" disabled={edges.start} onClick={() => moveShelf(-1)} className="grid size-11 place-items-center rounded-full border border-white disabled:opacity-50"><Icon name="back"/></button>
            <button type="button" aria-controls="recommended-shelf" aria-label="Next recommended products" disabled={edges.end} onClick={() => moveShelf(1)} className="grid size-11 place-items-center rounded-full border border-white disabled:opacity-50"><Icon name="arrow"/></button>
          </div>
        </div>
        <div className="grid items-end gap-4 sm:grid-cols-[.8fr_3.2fr]">
          <p className="px-5 text-sm leading-[1.45] sm:pl-[14%] sm:pr-0">A few essentials to get you started. Prices shown are for preview only.</p>
          <div ref={shelf} id="recommended-shelf" onScroll={checkShelf} className="flex snap-x items-stretch gap-3 overflow-x-auto px-5 py-1 sm:scroll-pl-1 sm:pl-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {products.map(p => <article key={p.id} className="flex w-[min(65vw,245px)] shrink-0 snap-start flex-col bg-[#eeebe4] p-2 text-ink sm:w-[29%] sm:min-w-[155px]">
              <a href={productHref(p)} className="block"><ProductArt p={p}/></a>
              <a href={productHref(p)} className="mt-2 flex min-h-11 items-center text-sm font-semibold leading-tight hover:underline">{p.name}</a>
              <p className="mb-2 mt-auto text-sm">{money(p.price)}</p>
              <button onClick={() => add(p.id)} className={`${editorialButton} min-h-11 px-3 py-2`} aria-label={`Add ${p.name} to bag`}>Add to bag</button>
            </article>)}
          </div>
        </div>
      </div>
    </section>

    <section aria-label="FAZCCO philosophy" className={`${editorialInset} relative isolate grid min-h-[210px] grid-cols-[.7fr_1.3fr] items-center gap-4 bg-[#d8cbb5] py-8 sm:min-h-0 sm:py-[6%]`}>
      <Image src="/images/cream.webp" alt="" className="absolute inset-0 -z-20 h-full w-full object-cover"/>
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-transparent to-[#f4eade]/70"/>
      <Butterfly className="mx-auto w-[72%] max-w-44 text-[#f8f3e9] drop-shadow-sm"/>
      <div><h2 className="text-[clamp(1.45rem,3.35vw,3.3rem)] font-medium leading-[1.01] tracking-[-.045em] text-[#242017]">Formulated with intention.<br/> Designed for real skin.</h2><p className="mt-2 text-sm text-[#242017]">Everyday care, one step at a time.</p></div>
    </section>
  </>
}

function App() {
  const [route, setRoute] = useState(window.location.hash)
  const [cart, setCart] = useState<Record<string, number>>({})
  const [category, selectCategory] = useState(categories[0])
  const [quantity, setQuantity] = useState(1)
  const [menu, setMenu] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const detail = useRef<HTMLHeadingElement>(null)
  const product = products.find(p => route === productHref(p))
  const invalidProduct = route.startsWith('#product/') && !product
  const isCatalog = route === '#catalog'
  const isHome = !product && !invalidProduct && !isCatalog
  const cartProducts = products.filter(p => cart[p.id] > 0)
  const count = cartProducts.reduce((n, p) => n + cart[p.id], 0)
  const subtotal = cartProducts.reduce((n, p) => n + cart[p.id] * p.price, 0)
  const visible = products.filter(p => category === categories[0] || p.type === category)

  useEffect(() => {
    const changed = () => {
      setRoute(window.location.hash)
      setQuantity(1)
      setMenu(false)
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])

  useEffect(() => {
    if (route.startsWith('#product/') || route === '#catalog') {
      window.scrollTo(0, 0)
      detail.current?.focus({ preventScroll: true })
    } else {
      const target = document.getElementById(route.slice(1))
      if (target) target.scrollIntoView()
      else window.scrollTo(0, 0)
    }
  }, [route])

  function update(id: string, amount: number) {
    setCart(previous => ({ ...previous, [id]: Math.max(0, Math.min(99, (previous[id] || 0) + amount)) }))
  }

  function openBag() {
    setMenu(false)
    if (!dialog.current?.open) dialog.current?.showModal()
  }

  function add(id: string, amount = 1) {
    update(id, amount)
    openBag()
  }

  return <div>
    <div id="top" className={isHome ? 'relative bg-[#eeece7] text-olive' : 'relative'}>
    <header className={isHome ? 'absolute inset-x-[8.3%] top-[clamp(12px,2.9vw,44px)] z-20 rounded-[clamp(13px,2vw,29px)] border border-white/40 bg-[#47352b]/55 text-[#fffaf0] backdrop-blur-md max-sm:inset-x-3' : 'relative z-20 border-b border-ink/10 bg-paper'}>
      <div className={`${isHome ? 'min-h-[clamp(52px,7.5vw,108px)] px-[2.5%]' : `${frame} min-h-[76px]`} grid grid-cols-[1fr_auto_1fr] items-center gap-1`}>
        <div className="flex items-center">
          <button className="grid size-11 place-items-center md:hidden" aria-label={menu ? 'Close menu' : 'Open menu'} aria-controls="mobile-nav" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name={menu ? 'close' : 'menu'}/></button>
          <a href="#top" aria-label="FAZCCO home" className="hidden size-11 place-items-center md:grid"><Butterfly className={`w-9 ${isHome ? '' : 'text-gold'}`}/></a>
        </div>
        <nav aria-label="Main navigation" className="hidden items-center gap-3 text-sm font-medium md:flex lg:gap-7">
          {links.map(link => <a className="inline-flex min-h-11 shrink-0 items-center hover:underline" aria-current={route === link.href ? 'page' : undefined} key={link.href} href={link.href}>{link.label}</a>)}
        </nav>
        <a href="#top" aria-label="FAZCCO home" className="grid size-11 place-items-center md:hidden"><Butterfly className={`w-8 ${isHome ? '' : 'text-gold'}`}/></a>
        <button onClick={openBag} className="relative grid size-11 place-items-center justify-self-end" aria-label={`Open bag, ${count} ${count === 1 ? 'item' : 'items'}`}><Icon name="bag" className="size-6"/>{count > 0 && <span className="absolute right-0 top-0 grid min-h-5 min-w-5 place-items-center rounded-full bg-[#eee8da] px-1 text-xs font-semibold text-olive">{count}</span>}</button>
      </div>
      <nav id="mobile-nav" aria-label="Mobile navigation" hidden={!menu} className="absolute top-[calc(100%+5px)] w-full rounded-xl border border-ink/15 bg-paper px-5 py-2 text-olive shadow-lg md:hidden">
        {links.map(link => <a key={link.href} href={link.href} onClick={() => setMenu(false)} className="flex min-h-11 items-center">{link.label}</a>)}
      </nav>
    </header>

    <main>
      {product ? <section className={`${frame} pb-20 pt-6 sm:pb-28`}>
        <a href="#catalog" className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><Icon name="back"/> Back to skincare</a>
        <div className="grid items-center gap-8 md:grid-cols-2 lg:gap-20">
          <div className="overflow-hidden"><ProductArt p={product}/></div>
          <div>
            <p className={`${eyebrow} mb-4 text-olive`}>{product.step} / {product.size}</p>
            <h1 ref={detail} tabIndex={-1} className="font-display text-4xl leading-tight lg:text-6xl">{product.name}</h1>
            <p className="mt-5 text-xl">{money(product.price)}</p>
            <p className="mt-1 text-sm">Preview price</p>
            <p className="my-6 max-w-md leading-7">{product.copy}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Quantity label={product.name} value={quantity} decrease={() => setQuantity(Math.max(1, quantity - 1))} increase={() => setQuantity(Math.min(99, quantity + 1))}/>
              <button className={solid} onClick={() => add(product.id, quantity)}>Add to bag <Icon name="bag"/></button>
            </div>
            <p className="mt-6 border-t border-ink/20 pt-5 text-sm">Storefront preview. Orders and payments aren’t available yet.</p>
          </div>
        </div>
      </section> : invalidProduct ? <section className={`${frame} py-20`}>
        <h1 ref={detail} tabIndex={-1} className="font-display text-4xl">Product not found</h1>
        <a href="#catalog" className={`${solid} mt-6`}>Browse skincare <Icon name="arrow"/></a>
      </section> : isCatalog ?
        <section id="catalog" className="bg-[#f0e9db]">
          <div className={`${frame} py-14 sm:py-20`}>
            <p className={`${eyebrow} text-olive`}>The FAZCCO collection</p>
            <h1 ref={detail} tabIndex={-1} className="mt-4 font-display text-[clamp(2.6rem,5vw,4.8rem)] leading-none tracking-[-.045em]">Skincare essentials</h1>
            <div className="mb-6 mt-7 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2" aria-label="Filter products">
                {categories.map(item => <button key={item} aria-pressed={category === item} onClick={() => selectCategory(item)} className={`${button} min-h-11 rounded-full border border-olive/30 px-4 py-2 ${category === item ? 'bg-olive text-white' : 'hover:bg-paper'}`}>{item}</button>)}
              </div>
              <p aria-live="polite" className="text-sm">{visible.length} products · Preview pricing</p>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-6 lg:grid-cols-4">
              {visible.map(p => <ProductCard key={p.id} p={p} add={add}/>)}
            </div>
          </div>
        </section> : <EditorialHome add={add}/>}
    </main>
    <footer className="bg-[#deded4] text-olive">
      <div className={`${isHome ? editorialInset : frame} py-8 sm:py-10`}>
        <a href="#top" aria-label="FAZCCO home" className="inline-flex min-h-11 items-center font-editorial text-5xl leading-none tracking-[-.09em]">fazcco</a>
        <p className="mt-1 text-sm">Everyday skincare by FAZCCO.</p>
        <div className="mt-4 flex flex-wrap items-start gap-x-12 gap-y-2">
          <nav aria-label="Footer navigation" className="grid grid-cols-2 gap-x-6 text-sm">{links.map(link => <a className="inline-flex min-h-11 items-center hover:underline" href={link.href} key={link.href}>{link.label}</a>)}</nav>
          <p className="flex min-h-11 items-center text-sm">Storefront preview · Payments disabled</p>
        </div>
      </div>
    </footer>
    </div>

    <dialog ref={dialog} aria-labelledby="bag-title" className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-[470px] overflow-hidden bg-paper text-ink backdrop:bg-black/55" onClick={event => { if (event.target === event.currentTarget) dialog.current?.close() }}>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-ink/15 p-5 sm:px-7">
          <h2 id="bag-title" className="font-display text-3xl">Your bag ({count})</h2>
          <button className="grid size-11 place-items-center hover:bg-ink/10" aria-label="Close bag" onClick={() => dialog.current?.close()}><Icon name="close"/></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 sm:px-7">
          {cartProducts.length === 0 ? <div className="py-14 text-center">
            <Icon name="bag" className="mx-auto mb-4 size-9"/>
            <p>Your bag is empty.</p>
            <a href="#catalog" onClick={() => dialog.current?.close()} className={`${solid} mt-5`}>Explore skincare <Icon name="arrow"/></a>
          </div> : cartProducts.map(p => <article className="flex gap-4 border-b border-ink/15 py-4 first:pt-0" key={p.id}>
            <a href={productHref(p)} onClick={() => dialog.current?.close()} className="w-24 shrink-0 self-start"><ProductArt p={p}/></a>
            <div className="min-w-0 flex-1">
              <a href={productHref(p)} onClick={() => dialog.current?.close()} className="inline-flex min-h-11 items-center font-display text-lg leading-tight hover:underline">{p.name}</a>
              <div className="mb-2 flex justify-between gap-2 text-sm"><span>{p.size}</span><span>{money(p.price * cart[p.id])}</span></div>
              <div className="flex flex-wrap items-center gap-x-3">
                <Quantity label={p.name} value={cart[p.id]} decrease={() => update(p.id, -1)} increase={() => update(p.id, 1)}/>
                <button className="min-h-11 text-sm underline" aria-label={`Remove ${p.name}`} onClick={() => update(p.id, -cart[p.id])}>Remove</button>
              </div>
            </div>
          </article>)}
        </div>
        {count > 0 && <div className="border-t border-ink/15 p-5 sm:px-7">
          <div className="flex justify-between font-semibold"><span>Subtotal</span><span>{money(subtotal)}</span></div>
          <button disabled className={`${button} mt-4 w-full cursor-not-allowed bg-[#e5dcc9] text-ink`}>Checkout unavailable</button>
          <p className="mt-3 text-sm leading-6">Payments are disabled in this preview. Your bag is kept only while this page is open.</p>
        </div>}
      </div>
    </dialog>
  </div>
}

function Quantity({ label, value, decrease, increase }: { label: string; value: number; decrease: () => void; increase: () => void }) {
  return <div className="inline-flex shrink-0 items-center border border-ink/30" role="group" aria-label={`${label} quantity`}>
    <button className="grid size-11 place-items-center hover:bg-ink/10" aria-label={`Decrease ${label} quantity`} onClick={decrease}><Icon name="minus" className="size-4"/></button>
    <span className="min-w-6 text-center text-sm tabular-nums" aria-live="polite">{value}</span>
    <button className="grid size-11 place-items-center hover:bg-ink/10" aria-label={`Increase ${label} quantity`} onClick={increase} disabled={value >= 99}><Icon name="plus" className="size-4"/></button>
  </div>
}

export default App
