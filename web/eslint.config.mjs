import next from "eslint-config-next";

const config = [
  ...next,
  { ignores: [".next/**", ".next-*/**", "node_modules/**", "public/**", "components/report/publik-report.js"] },
];

export default config;
