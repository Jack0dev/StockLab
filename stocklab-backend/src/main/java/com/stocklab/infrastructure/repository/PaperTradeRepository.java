package com.stocklab.infrastructure.repository;

import com.stocklab.domain.model.PaperTrade;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface PaperTradeRepository extends JpaRepository<PaperTrade, Long> {
    List<PaperTrade> findByStatusOrderByOpenedAtDesc(String status);
    List<PaperTrade> findTop100ByOrderByOpenedAtDesc();
    Optional<PaperTrade> findFirstBySymbolAndStatusOrderByOpenedAtDesc(String symbol, String status);
    List<PaperTrade> findBySymbolAndStatus(String symbol, String status);
}
