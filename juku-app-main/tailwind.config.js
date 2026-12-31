/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{js,ts,jsx,tsx,mdx}',
    './src/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  safelist: [
    'bg-slate-900',
    'bg-slate-800',
    'bg-slate-700',
    'bg-slate-600',
    'bg-violet-600',
    'bg-blue-600',
    'bg-blue-800',
    'bg-teal-600',
    'bg-rose-600',
    'bg-emerald-600',
    'bg-purple-600',
    'bg-orange-500',
    'bg-amber-500',
    'text-amber-300',
    'text-white',
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
