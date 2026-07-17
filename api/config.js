export const config = {
  runtime: 'edge',
};

export default async function handler(req) {
  const logo = "/static/assets/gazigpt-logo.svg";
  
  return new Response(JSON.stringify({
    logo: logo,
    context_limits: {
      "GaziGPT": 128000,
      "GaziGPT Extended": 128000,
      "GaziGPT Hyper": 384000
    }
  }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
}
