# Two factors, repeated measures, and the two together.
library(jsonlite)
set.seed(5)
# ---------------------------------------------------------------- two factors
two <- function(cells) {
  d <- do.call(rbind, lapply(seq_along(cells), function(i) do.call(rbind, lapply(seq_along(cells[[i]]), function(j) data.frame(a = i, b = j, y = cells[[i]][[j]])))))
  d$a <- factor(d$a); d$b <- factor(d$b)
  options(contrasts = c("contr.sum", "contr.poly"))
  full <- lm(y ~ a * b, d); iii <- drop1(full, . ~ ., test = "F"); mse <- deviance(full) / full$df.residual
  term <- function(ss, df) { f <- ss / df / mse; list(ss = ss, df = df, f = f, p = pf(f, df, full$df.residual, lower.tail = FALSE), eta2 = ss / (ss + deviance(full))) }
  ii <- list(a = deviance(lm(y ~ b, d)) - deviance(lm(y ~ a + b, d)), b = deviance(lm(y ~ a, d)) - deviance(lm(y ~ a + b, d)))
  na <- nlevels(d$a); nb <- nlevels(d$b)
  list(cells = cells, dfError = full$df.residual, mse = mse,
    III = list(a = term(iii["a", "Sum of Sq"], na - 1), b = term(iii["b", "Sum of Sq"], nb - 1), ab = term(iii["a:b", "Sum of Sq"], (na - 1) * (nb - 1))),
    II = list(a = term(ii$a, na - 1), b = term(ii$b, nb - 1)))
}
twoWay <- list(
  balanced = two(list(list(c(5, 6, 7, 6.5), c(8, 9, 7.5, 8.2)), list(c(6, 5.5, 7.2, 6.1), c(11, 12.2, 10.4, 11.9)))),
  unbalanced = two(list(list(c(5, 6, 7), c(8, 9, 7.5, 8.2, 8.8), c(4, 5.1)), list(c(6, 5.5, 7.2, 6.1, 5.9, 6.6), c(11, 12.2), c(7, 7.4, 6.2)), list(c(4.1, 3.9), c(6.6, 7.1, 6.9), c(9.4, 8.8, 9.9, 10.3)))))
# ---------------------------------------------------------- repeated measures
helmert <- function(k) { h <- contr.helmert(k); sweep(h, 2, sqrt(colSums(h^2)), "/") }
within <- function(E, ss, dfNum, dfErr) {   # E: covariance of the contrasts' residuals (sums of squares)
  d <- ncol(E); sse <- sum(diag(E)); gg <- sum(diag(E))^2 / (d * sum(E * E)); hf <- min(1, ((dfErr + 1) * d * gg - 2) / (d * (dfErr - d * gg)))
  f <- (ss / (dfNum * d)) / (sse / (dfErr * d)); p <- function(e) pf(f, dfNum * d * e, dfErr * d * e, lower.tail = FALSE)
  list(f = f, df1 = dfNum * d, df2 = dfErr * d, p = p(1), gg = gg, hf = hf, pGG = p(gg), pHF = p(hf), eta2 = ss / (ss + sse))
}
one <- function(m) {
  k <- ncol(m); n <- nrow(m); fit <- lm(m ~ 1); a <- anova(fit, X = ~1, test = "Spherical"); s <- stats:::sphericity(SSD(fit), T = t(helmert(k)))
  mt <- if (k > 2) mauchly.test(fit, X = ~1) else NULL
  z <- m %*% helmert(k); r <- within(crossprod(scale(z, scale = FALSE)), n * sum(colMeans(z)^2), 1, n - 1)
  stopifnot(all.equal(r$f, a[1, "F"]), all.equal(r$pGG, a[1, "G-G Pr"]), all.equal(r$pHF, a[1, "H-F Pr"]), all.equal(r$gg, s$GG.eps))
  c(list(rows = m), r, list(w = if (k > 2) mt$statistic[[1]] else 1, pMauchly = if (k > 2) mt$p.value else 1))
}
sim <- function(n, k, shift, rho = 0.8) { b <- rnorm(n, 50, 6); round(t(sapply(b, function(x) { e <- as.numeric(arima.sim(list(ar = rho), k, n.start = 50)) * 2; x + e + shift })), 2) }
repeated <- list(three = one(sim(9, 3, c(0, 1, 4))), five = one(sim(14, 5, c(0, 1, 1.5, 2.5, 4))), two = one(sim(7, 2, c(0, 2))))
# --------------------------------------------- groups followed over time (III)
mixed <- function(parts) {
  y <- do.call(rbind, parts); g <- factor(rep(seq_along(parts), sapply(parts, nrow))); k <- ncol(y); G <- nlevels(g); N <- nrow(y)
  between <- anova(lm(rowMeans(y) ~ g)); z <- y %*% helmert(k)
  contrasts(g) <- contr.sum(G); fit <- lm(z ~ g); E <- crossprod(residuals(fit)); X <- model.matrix(~g)
  ssDrop <- function(keep) sum(diag(crossprod(residuals(lm(z ~ 0 + X[, keep, drop = FALSE]))) - E))
  long <- data.frame(y = as.numeric(y), g = rep(g, k), t = factor(rep(seq_len(k), each = N)), id = factor(rep(seq_len(N), k)))
  a <- summary(aov(y ~ g * t + Error(id / t), long))
  r <- list(parts = parts, group = list(f = between[1, 4], df1 = between[1, 1], df2 = between[2, 1], p = between[1, 5], eta2 = between[1, 2] / sum(between[, 2])),
    time = within(E, ssDrop(-1), 1, N - G), interaction = within(E, ssDrop(1), G - 1, N - G))
  # aov's F for group and for the interaction do not depend on the order of the terms.
  stopifnot(all.equal(r$group$f, a[[1]][[1]][1, 4]), all.equal(r$interaction$f, a[[2]][[1]][2, 4]))
  r
}
mixedOut <- list(balanced = mixed(list(sim(8, 4, c(0, 1, 2, 3)), sim(8, 4, c(0, 3, 6, 8)))),
  unbalanced = mixed(list(sim(6, 3, c(0, 1, 2)), sim(11, 3, c(1, 3, 6)), sim(9, 3, c(0, 0, 1)))))
# --------------------------------------------- both factors within the patient
both <- function(m, a, b) {  # columns run over b within a
  n <- nrow(m); la <- helmert(a); lb <- helmert(b); ja <- rep(1 / sqrt(a), a); jb <- rep(1 / sqrt(b), b)
  eff <- function(C) { z <- m %*% C; within(crossprod(scale(z, scale = FALSE)), n * sum(colMeans(z)^2), 1, n - 1) }
  r <- list(rows = m, a = eff(kronecker(la, jb)), b = eff(kronecker(ja, lb)), ab = eff(kronecker(la, lb)))
  long <- data.frame(y = as.numeric(m), id = factor(rep(seq_len(n), a * b)), a = factor(rep(rep(seq_len(a), each = b), each = n)), b = factor(rep(rep(seq_len(b), a), each = n)))
  s <- summary(aov(y ~ a * b + Error(id / (a * b)), long))
  stopifnot(all.equal(r$a$f, s[["Error: id:a"]][[1]][1, 4]), all.equal(r$b$f, s[["Error: id:b"]][[1]][1, 4]), all.equal(r$ab$f, s[["Error: id:a:b"]][[1]][1, 4]))
  r
}
crossed <- both(cbind(sim(10, 3, c(0, 1, 2)), sim(10, 3, c(1, 4, 7))), 2, 3)
cat(toJSON(list(twoWay = twoWay, repeated = repeated, mixed = mixedOut, crossed = crossed), auto_unbox = TRUE, digits = I(15)))
